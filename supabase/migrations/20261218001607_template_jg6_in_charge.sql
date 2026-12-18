-- In-Charge corresponds to JG6 (Team Leader); Supervisor (JG7) is higher
update public.industry_templates
   set content = jsonb_set(content, '{job_grades}', (
         select jsonb_agg(
                  case when e->>'code' = 'JG6'
                       then e || '{"name":"組長／製程負責人","name_en":"Team Leader / In-Charge"}'::jsonb
                       else e end
                  order by ord)
           from jsonb_array_elements(content->'job_grades') with ordinality t(e, ord)))
 where code = 'printing_packaging';
