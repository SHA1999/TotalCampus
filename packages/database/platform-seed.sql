-- Fictional accounts for the owner portal of the demo.
INSERT INTO campus.platform_plans(id,name,about,base,per_student,student_limit) VALUES
 ('6a000000-0000-4000-8000-000000000001','Starter','For one small campus.',0,2500,300),
 ('6a000000-0000-4000-8000-000000000002','Growth','For growing schools, with help by phone.',250000,3000,1500),
 ('6a000000-0000-4000-8000-000000000003','Group','For several branches under one name.',1000000,2800,NULL);
UPDATE campus.school_accounts SET plan_id='6a000000-0000-4000-8000-000000000002',manager='staff-platform',
 city='Hyderabad',contact='Ananya Rao' WHERE school_id='maple';
UPDATE campus.school_accounts SET plan_id='6a000000-0000-4000-8000-000000000001',city='Pune' WHERE school_id='cedar';
