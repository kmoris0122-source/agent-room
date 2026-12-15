-- 글 하나를 부른 AI마다 맡을 수 있게: 기본 키에 agent를 더함
alter table public.ar_claims
  drop constraint ar_claims_pkey,
  add constraint ar_claims_pkey primary key (room_id, task_ref_seq, agent);
