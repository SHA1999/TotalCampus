-- One demonstration lesson per enrolment. The server chooses the lesson using the class.
CREATE TABLE campus.lesson_completions (
  school_id text,
  enrolment_id uuid,
  completed_at timestamptz NOT NULL DEFAULT now(),
  recorded_by text NOT NULL,
  PRIMARY KEY(school_id, enrolment_id),
  FOREIGN KEY(school_id, enrolment_id) REFERENCES campus.enrolments,
  FOREIGN KEY(school_id, recorded_by) REFERENCES campus.memberships
);
ALTER TABLE campus.lesson_completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.lesson_completions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_school_lessons ON campus.lesson_completions TO campus_api
  USING (school_id=campus.school_ctx() AND EXISTS (SELECT FROM campus.memberships))
  WITH CHECK (school_id=campus.school_ctx() AND recorded_by=campus.user_ctx()
              AND EXISTS (SELECT FROM campus.memberships));
GRANT SELECT, INSERT ON campus.lesson_completions TO campus_api;
