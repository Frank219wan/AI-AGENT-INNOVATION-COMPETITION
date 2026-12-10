-- Agent write approvals (B9, A2, A3). Runs after staff_action_assertions.sql,
-- which creates the synthetic staff users. 2030-12-24 06:00Z = 14:00 local.
do $$
declare
  s uuid := '00000000-0000-4000-8000-000000000001';
  staff uuid := '00000000-0000-4000-8000-0000000000a1';
  manager uuid := '00000000-0000-4000-8000-0000000000a2';
  inactive uuid := '00000000-0000-4000-8000-0000000000a3';
  b bytea := decode(repeat('5a11',16),'hex');
  other bytea := decode(repeat('5a12',16),'hex');
  fp bytea := decode(repeat('ab',32),'hex');
  r jsonb;
  a uuid;
  a2 uuid;
  v_ticket uuid;
  v_ann uuid;
  v_version bigint;
begin
  -- Without a valid approval nothing is issued.
  r := private.issue_ticket_with_approval_at(s,b,gen_random_uuid(),'approval-issue-key-01',fp,
    gen_random_uuid(),decode(repeat('5b11',16),'hex'),'v1','2030-12-24 06:00:00+00');
  if r->>'code' <> 'APPROVAL_REQUIRED' then raise exception 'unknown approval: %',r; end if;

  r := private.create_issue_approval_at(s,b,'2030-12-24 06:00:00+00');
  a := (r->>'approvalId')::uuid;
  if r->>'code' <> 'OK' or r->>'expiresAt' <> '2030-12-24T06:02:00.000000Z' then
    raise exception 'create issue approval: %',r; end if;

  -- Bound to the confirming browser.
  r := private.issue_ticket_with_approval_at(s,other,a,'approval-issue-key-02',fp,
    gen_random_uuid(),decode(repeat('5b12',16),'hex'),'v1','2030-12-24 06:00:30+00');
  if r->>'code' <> 'APPROVAL_REQUIRED' then raise exception 'foreign browser: %',r; end if;

  -- Expired after 120 seconds.
  r := private.issue_ticket_with_approval_at(s,b,a,'approval-issue-key-03',fp,
    gen_random_uuid(),decode(repeat('5b13',16),'hex'),'v1','2030-12-24 06:02:00+00');
  if r->>'code' <> 'APPROVAL_EXPIRED' then raise exception 'expired approval: %',r; end if;
  if exists(select 1 from public.tickets where browser_credential_digest=b) then
    raise exception 'ticket issued without valid approval'; end if;

  -- Valid approval: issue once, consume, event attributed to the agent.
  r := private.create_issue_approval_at(s,b,'2030-12-24 06:03:00+00');
  a := (r->>'approvalId')::uuid;
  r := private.issue_ticket_with_approval_at(s,b,a,'approval-issue-key-04',fp,
    gen_random_uuid(),decode(repeat('5b14',16),'hex'),'v1','2030-12-24 06:03:30+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'false' then raise exception 'approved issue: %',r; end if;
  v_ticket := (r->>'ticketId')::uuid;
  if (select consumed_ref from public.agent_approvals where id=a) <> v_ticket then
    raise exception 'approval not consumed'; end if;
  if (select actor_type||':'||(metadata->>'approvalId') from public.queue_events
      where ticket_id=v_ticket and action='issue') <> 'agent:'||a then
    raise exception 'issue event not attributed to agent'; end if;

  -- Exact retry replays; a different request cannot reuse the consumed approval.
  r := private.issue_ticket_with_approval_at(s,b,a,'approval-issue-key-04',fp,
    gen_random_uuid(),decode(repeat('5b15',16),'hex'),'v1','2030-12-24 06:03:40+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'true' or (r->>'ticketId')::uuid <> v_ticket then
    raise exception 'approved replay: %',r; end if;
  r := private.issue_ticket_with_approval_at(s,b,a,'approval-issue-key-05',fp,
    gen_random_uuid(),decode(repeat('5b16',16),'hex'),'v1','2030-12-24 06:03:50+00');
  if r->>'code' <> 'APPROVAL_EXPIRED' or r->>'reason' <> 'APPROVAL_USED' then
    raise exception 'approval reused: %',r; end if;

  -- A business refusal does not consume the approval.
  r := private.create_issue_approval_at(s,b,'2030-12-24 06:04:00+00');
  a2 := (r->>'approvalId')::uuid;
  r := private.issue_ticket_with_approval_at(s,b,a2,'approval-issue-key-06',fp,
    gen_random_uuid(),decode(repeat('5b17',16),'hex'),'v1','2030-12-24 06:04:10+00');
  if r->>'code' <> 'CONFLICT' or r->>'reason' <> 'ACTIVE_TICKET' then
    raise exception 'second active ticket: %',r; end if;
  if (select consumed_at from public.agent_approvals where id=a2) is not null then
    raise exception 'refused write consumed approval'; end if;

  -- ---------- Announcements ----------
  r := private.create_announcement_approval_at(inactive,s,'Closing soon','2030-12-24 08:00:00+00');
  if r->>'code' <> 'FORBIDDEN' then raise exception 'inactive approval: %',r; end if;
  r := private.create_announcement_approval_at(staff,s,'   ','2030-12-24 08:00:00+00');
  if r->>'code' <> 'VALIDATION_ERROR' then raise exception 'blank text: %',r; end if;

  r := private.create_announcement_approval_at(staff,s,
    'Queue closes at 17:00; later tickets may not be served.','2030-12-24 08:00:00+00');
  a := (r->>'approvalId')::uuid;
  if r->>'code' <> 'OK' then raise exception 'announcement approval: %',r; end if;

  -- Changed text, another staff member, or a model-invented id: refused.
  r := private.publish_announcement_at(staff,a,
    'Queue closes at 17:00; later tickets WILL be served.',null,true,'2030-12-24 08:00:30+00');
  if r->>'code' <> 'APPROVAL_REQUIRED' then raise exception 'changed text: %',r; end if;
  r := private.publish_announcement_at(manager,a,
    'Queue closes at 17:00; later tickets may not be served.',null,true,'2030-12-24 08:00:30+00');
  if r->>'code' <> 'APPROVAL_REQUIRED' then raise exception 'other staff: %',r; end if;
  r := private.publish_announcement_at(staff,gen_random_uuid(),
    'Queue closes at 17:00; later tickets may not be served.',null,true,'2030-12-24 08:00:30+00');
  if r->>'code' <> 'APPROVAL_REQUIRED' then raise exception 'invented id: %',r; end if;
  r := private.publish_announcement_at(staff,a,
    'Queue closes at 17:00; later tickets may not be served.',null,true,'2030-12-24 08:02:00+00');
  if r->>'code' <> 'APPROVAL_EXPIRED' then raise exception 'expired announcement: %',r; end if;
  if exists(select 1 from public.announcements where text like 'Queue closes at 17:00%') then
    raise exception 'announcement published without valid approval'; end if;

  r := private.create_announcement_approval_at(staff,s,
    'Queue closes at 17:00; later tickets may not be served.','2030-12-24 08:03:00+00');
  a := (r->>'approvalId')::uuid;
  select version into v_version from public.stations where id=s;
  r := private.publish_announcement_at(staff,a,
    'Queue closes at 17:00; later tickets may not be served.',v_version,true,
    '2030-12-24 08:03:30+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'false'
     or (r->>'queueVersion')::bigint <> v_version+1 then
    raise exception 'publish: %',r; end if;
  v_ann := (r->'announcement'->>'id')::uuid;
  if (select approver_id from public.announcements where id=v_ann) <> staff then
    raise exception 'approver not recorded'; end if;
  if (select count(*) from public.queue_events where action='publish_announcement'
      and actor_type='agent' and metadata->>'announcementId'=v_ann::text) <> 1 then
    raise exception 'publish event'; end if;
  r := private.publish_announcement_at(staff,a,
    'Queue closes at 17:00; later tickets may not be served.',v_version,true,
    '2030-12-24 08:03:40+00');
  if r->>'code' <> 'OK' or r->>'replay' <> 'true'
     or (r->'announcement'->>'id')::uuid <> v_ann then
    raise exception 'publish replay: %',r; end if;
  if (select count(*) from public.announcements where text like 'Queue closes at 17:00%') <> 1 then
    raise exception 'duplicate announcement'; end if;

  -- A newer approved announcement withdraws the previous one.
  r := private.create_announcement_approval_at(manager,s,'Counter reopened.','2030-12-24 08:05:00+00');
  r := private.publish_announcement_at(manager,(r->>'approvalId')::uuid,'Counter reopened.',
    null,false,'2030-12-24 08:05:10+00');
  if r->>'code' <> 'OK' or (select status from public.announcements where id=v_ann) <> 'withdrawn'
     or (select count(*) from public.announcements where station_id=s and status='published') <> 1 then
    raise exception 'withdraw previous: %',r; end if;
end $$;
