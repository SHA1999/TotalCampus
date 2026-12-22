-- The library: books, documents, videos, recordings and articles for a range of classes, outside any course.
CREATE TABLE campus.library_items (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Book','Document','Video','Audio','Article')),
  title text NOT NULL CHECK(length(title) BETWEEN 2 AND 160),
  -- Who wrote or made it, as printed on the item. The person who added it is the actor.
  creator text NOT NULL DEFAULT '' CHECK(length(creator)<=120),
  summary text NOT NULL DEFAULT '' CHECK(length(summary)<=2000),
  subject_id uuid, first_grade integer NOT NULL, last_grade integer NOT NULL,
  -- An item is one of these three: a file, a link or its own text.
  file_id uuid, link text NOT NULL DEFAULT '' CHECK(link='' OR (link ~* '^https://' AND length(link)<=500)),
  body text NOT NULL DEFAULT '' CHECK(length(body)<=50000),
  cover_id uuid,
  published boolean NOT NULL DEFAULT false,
  actor text NOT NULL, version integer NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects,
  FOREIGN KEY(school_id,first_grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,last_grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,file_id) REFERENCES campus.learning_files,
  FOREIGN KEY(school_id,cover_id) REFERENCES campus.learning_files,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(first_grade<=last_grade),
  CHECK(num_nonnulls(file_id,nullif(link,''),nullif(body,''))=1),
  CHECK((kind='Article')=(body<>''))
);
CREATE INDEX library_by_date ON campus.library_items(school_id,created DESC,id);
CREATE INDEX library_by_title ON campus.library_items(school_id,lower(title),id);
CREATE INDEX library_by_file ON campus.library_items(school_id,file_id) WHERE file_id IS NOT NULL;
CREATE INDEX library_by_cover ON campus.library_items(school_id,cover_id) WHERE cover_id IS NOT NULL;
-- Where one person stopped reading or watching, and what they saved for later. Nobody else sees it.
CREATE TABLE campus.library_reads (
  school_id text NOT NULL, item_id uuid NOT NULL, login text NOT NULL,
  -- A page, a chapter and position, or seconds. Only the reader of that kind of item understands it.
  place text NOT NULL DEFAULT '' CHECK(length(place)<=40),
  percent smallint NOT NULL DEFAULT 0 CHECK(percent BETWEEN 0 AND 100),
  saved boolean NOT NULL DEFAULT false,
  opened timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,login,item_id),
  FOREIGN KEY(school_id,item_id) REFERENCES campus.library_items ON DELETE CASCADE,
  FOREIGN KEY(school_id,login) REFERENCES campus.memberships
);
CREATE INDEX library_reads_by_item ON campus.library_reads(school_id,item_id);

-- Managers and course creators edit every item. A teacher edits the ones they added.
CREATE FUNCTION campus.edits_library(added_by text) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.learning_manager() OR campus.has_role(ARRAY['Course Creator'])
  OR (campus.has_role(ARRAY['Education User']) AND added_by=campus.user_ctx())
$$;
-- The classes of the caller's own children, or of the student who is signed in.
CREATE FUNCTION campus.family_grades() RETURNS integer[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(array_agg(DISTINCT c.grade),'{}') FROM campus.family_children() c WHERE c.active
$$;
-- Subject names for the filter and the form. Families cannot read the subjects table.
CREATE FUNCTION campus.library_subjects() RETURNS TABLE(id uuid, name text, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,u.name,u.active FROM campus.subjects u WHERE u.school_id=campus.school_ctx()
  AND (campus.learning_staff() OR cardinality(campus.family_grades())>0)
$$;
-- The name of the person who added an item. Called only for items the caller can already see.
CREATE FUNCTION campus.library_adder(item uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.display_name FROM campus.library_items i JOIN campus.memberships m ON (m.school_id,m.user_id)=(i.school_id,i.actor)
 WHERE i.school_id=campus.school_ctx() AND i.id=item
$$;

ALTER TABLE campus.library_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.library_items FORCE ROW LEVEL SECURITY;
ALTER TABLE campus.library_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.library_reads FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON campus.library_items FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
 AND (SELECT campus.learning_staff()) AND (published OR campus.edits_library(actor)));
CREATE POLICY family_read ON campus.library_items FOR SELECT TO campus_api USING (school_id=campus.school_ctx() AND published
 AND EXISTS(SELECT FROM unnest((SELECT campus.family_grades())) g WHERE g BETWEEN first_grade AND last_grade));
CREATE POLICY item_insert ON campus.library_items FOR INSERT TO campus_api WITH CHECK (school_id=campus.school_ctx()
 AND actor=campus.user_ctx() AND campus.has_role(ARRAY['Admin','ERP Admin','Moderator','Course Creator','Education User']));
CREATE POLICY item_update ON campus.library_items FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.edits_library(actor))
 WITH CHECK (school_id=campus.school_ctx() AND campus.edits_library(actor));
CREATE POLICY item_delete ON campus.library_items FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.edits_library(actor));
CREATE POLICY own_reads ON campus.library_reads TO campus_api
 USING (school_id=campus.school_ctx() AND login=campus.user_ctx())
 WITH CHECK (school_id=campus.school_ctx() AND login=campus.user_ctx() AND EXISTS(SELECT FROM campus.library_items i
  WHERE i.school_id=library_reads.school_id AND i.id=library_reads.item_id));
-- Whoever can see an item can open its file and cover.
CREATE POLICY library_file ON campus.learning_files FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
 AND (EXISTS(SELECT FROM campus.library_items i WHERE i.school_id=learning_files.school_id AND i.file_id=learning_files.id)
  OR EXISTS(SELECT FROM campus.library_items i WHERE i.school_id=learning_files.school_id AND i.cover_id=learning_files.id)));

GRANT SELECT,DELETE ON campus.library_items TO campus_api;
GRANT INSERT(school_id,id,kind,title,creator,summary,subject_id,first_grade,last_grade,file_id,link,body,cover_id,published,actor),
 UPDATE(kind,title,creator,summary,subject_id,first_grade,last_grade,file_id,link,body,cover_id,published,version)
 ON campus.library_items TO campus_api;
GRANT SELECT,INSERT(school_id,item_id,login,place,percent,saved),UPDATE(place,percent,saved,opened)
 ON campus.library_reads TO campus_api;
REVOKE ALL ON FUNCTION campus.edits_library(text),campus.family_grades(),campus.library_subjects(),campus.library_adder(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.edits_library(text),campus.family_grades(),campus.library_subjects(),campus.library_adder(uuid) TO campus_api;

-- A file in the library is in use, even when no lesson shows it.
CREATE OR REPLACE FUNCTION campus.clean_files() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 DELETE FROM campus.learning_files f WHERE f.school_id=campus.school_ctx() AND f.created<now()-interval '1 day'
  AND NOT EXISTS(SELECT FROM campus.learning_attachments a WHERE (a.school_id,a.file_id)=(f.school_id,f.id))
  AND NOT EXISTS(SELECT FROM campus.library_items i WHERE i.school_id=f.school_id AND i.file_id=f.id)
  AND NOT EXISTS(SELECT FROM campus.library_items i WHERE i.school_id=f.school_id AND i.cover_id=f.id)
$$;
