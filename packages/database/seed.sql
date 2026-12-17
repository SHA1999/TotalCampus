INSERT INTO campus.schools VALUES ('maple','Maple Grove School'), ('cedar','Cedar Heights School');
INSERT INTO campus.memberships(school_id,user_id,display_name) VALUES
 ('maple','staff-maple','Ananya Rao'),('cedar','staff-cedar','Kabir Das');
INSERT INTO campus.courses SELECT id,g,'Class '||g||' Foundations' FROM campus.schools CROSS JOIN generate_series(1,12) g;

WITH demo AS (
 SELECT s.id, n,
   (ARRAY['Aarav Sharma','Diya Patel','Ishaan Verma','Meera Nair','Kabir Singh','Anaya Gupta','Vihaan Rao','Sara Khan','Rohan Mehta','Zoya Ali','Dhruv Joshi','Neha Shah','Anika Bose','Dev Iyer','Priya Kumar','Aditya Das','Tara Jain','Aryan Kapoor','Nisha Roy','Krish Malhotra','Anvi Sen','Karan Shah','Sia Paul','Nikhil Joshi','Jay Bhat','Aisha Malik','Veda Shetty','Samir Kaur','Reyansh Das','Mira George','Aditi Rana','Tejas Naik','Om Tiwari','Arjun Bansal','Mahira Anand','Anil Pai'])[n] AS student
 FROM campus.schools s CROSS JOIN generate_series(1,36) n
 WHERE (s.id='maple' AND n<=26) OR (s.id='cedar' AND n>=23)
)
INSERT INTO campus.enquiries(school_id,id,student,guardian,phone,grade,source,follow_up,stage,created,updated)
SELECT id, gen_random_uuid(), student,
 (ARRAY['Ravi','Kavita','Riya','Amit','Sunita','Gaurav','Kiran','Vinay'])[1+(n-1)%8]||' '||split_part(student,' ',2),
 '900000'||lpad((n+CASE WHEN id='cedar' THEN 100 ELSE 0 END)::text,4,'0'),1+(n*3+n/4)%10,
 (ARRAY['Website','Referral','Walk-in','Phone','Social media'])[1+(n-1)%5],
 CASE WHEN n%6=0 THEN NULL ELSE current_date+((n*5)%7-2) END,
 (ARRAY['New','Contacted','Visit scheduled','Applied','New','Admitted'])[1+(n-1)%6],
 now()-interval '1 day'*(CASE WHEN id='maple' THEN
 (ARRAY[0,0,1,1,1,2,2,3,5,5,5,5,6,6,7,8,9,9,10,11,11,11,12,13,14,15])[n] ELSE n-23 END)
 -interval '20 minutes'*n,now()-interval '15 minutes'*n
FROM demo;
INSERT INTO campus.enrolments(school_id,enquiry_id,grade)
 SELECT school_id,id,grade FROM campus.enquiries WHERE stage='Admitted' ORDER BY created;
INSERT INTO campus.invoices SELECT school_id,id,250000 FROM campus.enrolments;
INSERT INTO campus.receipts(school_id,enrolment_id,issued_by)
 SELECT school_id,id,'staff-'||school_id FROM campus.enrolments WHERE admission_no%2=0;
