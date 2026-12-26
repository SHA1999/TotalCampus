-- A second provider for when the first does not answer, a switch for each AI feature, and the school's own instructions.
ALTER TABLE campus.ai_settings
  ADD COLUMN backup_provider text CHECK(backup_provider IN ('Claude','ChatGPT','Gemini','Custom')),
  ADD COLUMN backup_model text NOT NULL DEFAULT '' CHECK(length(backup_model)<=120),
  ADD COLUMN features text[] NOT NULL DEFAULT '{Quiz,Lesson,"Class advice"}'
    CHECK(features<@'{Quiz,Lesson,"Class advice"}'::text[]),
  ADD COLUMN guidance text NOT NULL DEFAULT '' CHECK(length(guidance)<=1000),
  ADD CHECK((backup_provider IS NULL)=(backup_model=''));
GRANT INSERT(backup_provider,backup_model,features,guidance),UPDATE(backup_provider,backup_model,features,guidance)
 ON campus.ai_settings TO campus_api;

-- Why a request failed, in one word. The provider's own text can repeat the question, so it is never kept.
ALTER TABLE campus.ai_runs ADD COLUMN trouble text
  CHECK(trouble IN ('Key','Model','Busy','Crowded','Declined','Long','Unreadable','Down'));
ALTER TABLE campus.ai_runs DROP CONSTRAINT ai_runs_feature_check,
  ADD CONSTRAINT ai_runs_feature_check CHECK(feature IN ('Quiz','Lesson','Class advice','Try-out'));

-- Try-outs belong to administrators and everything else to teaching staff. A request that never ended, such as
-- when the server restarted, stops counting after five minutes.
CREATE OR REPLACE FUNCTION campus.start_ai(run uuid, purpose text, used_provider text, used_model text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE most integer;
BEGIN
 IF NOT (CASE WHEN purpose='Try-out' THEN campus.school_admin() ELSE campus.learning_staff() END) THEN RETURN 'Denied'; END IF;
 PERFORM pg_advisory_xact_lock(46,hashtext(campus.school_ctx()));
 IF EXISTS(SELECT FROM campus.ai_runs r WHERE (r.school_id,r.id)=(campus.school_ctx(),run)) THEN RETURN 'Repeat'; END IF;
 UPDATE campus.ai_runs r SET status='Failed',trouble='Down'
 WHERE r.school_id=campus.school_ctx() AND r.status='Running' AND r.created<now()-interval '5 minutes';
 most:=coalesce((SELECT s.daily_limit FROM campus.ai_settings s WHERE s.school_id=campus.school_ctx()),100);
 IF (SELECT count(*) FROM campus.ai_runs r WHERE r.school_id=campus.school_ctx() AND r.status<>'Failed'
  AND r.created>=campus.school_day()::timestamp AT TIME ZONE 'Asia/Kolkata')>=most THEN RETURN 'Limit'; END IF;
 INSERT INTO campus.ai_runs(school_id,id,actor,feature,provider,model)
 VALUES(campus.school_ctx(),run,campus.user_ctx(),purpose,used_provider,used_model);
 RETURN 'Started';
END $$;

-- Records who answered in the end, because the backup can answer instead of the first provider.
DROP FUNCTION campus.finish_ai(uuid,boolean,integer,integer);
CREATE FUNCTION campus.finish_ai(run uuid, reason text, used_provider text, used_model text, sent integer, received integer)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.ai_runs r SET status=CASE WHEN reason IS NULL THEN 'Done' ELSE 'Failed' END,trouble=reason,
  provider=used_provider,model=used_model,tokens_in=sent,tokens_out=received
 WHERE (r.school_id,r.id,r.actor)=(campus.school_ctx(),run,campus.user_ctx()) AND r.status='Running'
$$;
REVOKE ALL ON FUNCTION campus.finish_ai(uuid,text,text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.finish_ai(uuid,text,text,text,integer,integer) TO campus_api;

-- The last requests with each person's name. A membership shows only itself, so a plain join would hide everyone
-- except the administrator who is reading.
CREATE FUNCTION campus.recent_ai() RETURNS TABLE(id uuid, name text, feature text, provider text, model text,
 status text, trouble text, created timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT r.id,m.display_name,r.feature,r.provider,r.model,r.status,r.trouble,r.created
 FROM campus.ai_runs r JOIN campus.memberships m ON (m.school_id,m.user_id)=(r.school_id,r.actor)
 WHERE r.school_id=campus.school_ctx() AND campus.school_admin() ORDER BY r.created DESC,r.id LIMIT 20
$$;
REVOKE ALL ON FUNCTION campus.recent_ai() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.recent_ai() TO campus_api;
