-- B9 human approval for Agent writes. An approval is created only by a human
-- action (same-origin browser click or authenticated staff), bound to that actor
-- and to a digest of the exact action parameters, lasts at most 120 seconds, and
-- is consumed in the same transaction as the write. LLM tool arguments never
-- contain approvals: the server executor passes the approval id separately.
alter table public.agent_approvals
  add constraint agent_approvals_action_check
    check (action in ('issue_ticket','publish_announcement')),
  add column consumed_ref uuid,
  add constraint agent_approvals_consumed_ref
    check ((consumed_at is null) = (consumed_ref is null));

-- Canonical parameter digests, computed only in the database.
create function private.approval_digest(p_action text, p_station_id uuid, p_text text)
returns bytea language sql immutable set search_path = ''
as $$
  select sha256(convert_to(
    'ParcelFlowAI:approval:v1' || chr(10) || p_action || chr(10) ||
    p_station_id::text || chr(10) || coalesce(p_text,''), 'UTF8'))
$$;
revoke all on function private.approval_digest(text,uuid,text)
  from public, anon, authenticated, service_role;

-- ---------- Personal Agent: issue a ticket for the confirming browser ----------

create function private.create_issue_approval_at(
  p_station_id uuid, p_browser_digest bytea, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare v_id uuid; v_expires timestamptz := p_as_of + interval '120 seconds';
begin
  if octet_length(p_browser_digest) <> 32 then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  if not exists(select 1 from public.stations where id=p_station_id) then
    return jsonb_build_object('code','NOT_FOUND');
  end if;
  insert into public.agent_approvals
    (station_id,actor_type,actor_digest,action,parameters_digest,created_at,expires_at)
  values (p_station_id,'browser',p_browser_digest,'issue_ticket',
    private.approval_digest('issue_ticket',p_station_id,null),p_as_of,v_expires)
  returning id into v_id;
  return jsonb_build_object('code','OK','approvalId',v_id,
    'action','issue_ticket','expiresAt',public.utc_iso(v_expires));
end $$;
revoke all on function private.create_issue_approval_at(uuid,bytea,timestamptz)
  from public, anon, authenticated, service_role;

create function private.issue_ticket_with_approval_at(
  p_station_id uuid, p_browser_digest bytea, p_approval_id uuid,
  p_idempotency_key text, p_fingerprint bytea, p_ticket_id uuid,
  p_token_digest bytea, p_key_version text, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_approval public.agent_approvals%rowtype;
  v_claimed uuid;
  r jsonb;
begin
  if p_approval_id is null or octet_length(p_browser_digest) <> 32 then
    return jsonb_build_object('code','APPROVAL_REQUIRED');
  end if;
  perform private.expire_due_tickets_at(p_station_id,p_as_of); -- station lock
  select * into v_approval from public.agent_approvals
    where id=p_approval_id and station_id=p_station_id for update;
  if not found or v_approval.actor_type <> 'browser'
     or v_approval.actor_digest <> p_browser_digest
     or v_approval.action <> 'issue_ticket'
     or v_approval.parameters_digest <> private.approval_digest('issue_ticket',p_station_id,null) then
    return jsonb_build_object('code','APPROVAL_REQUIRED');
  end if;
  if v_approval.consumed_at is not null then
    -- Only an exact retry of the request that consumed it may replay.
    select ticket_id into v_claimed from public.issue_idempotency
      where station_id=p_station_id and browser_credential_digest=p_browser_digest
        and idempotency_key=p_idempotency_key;
    if v_claimed is not null and v_claimed = v_approval.consumed_ref then
      return private.issue_ticket_at(p_station_id,p_browser_digest,p_idempotency_key,
        p_fingerprint,p_ticket_id,p_token_digest,p_key_version,p_as_of);
    end if;
    return jsonb_build_object('code','APPROVAL_EXPIRED','reason','APPROVAL_USED');
  end if;
  if p_as_of >= v_approval.expires_at then
    return jsonb_build_object('code','APPROVAL_EXPIRED');
  end if;
  r := private.issue_ticket_at(p_station_id,p_browser_digest,p_idempotency_key,
    p_fingerprint,p_ticket_id,p_token_digest,p_key_version,p_as_of);
  if r->>'code' = 'OK' and r->>'replay' = 'false' then
    update public.agent_approvals set consumed_at=p_as_of,
      consumed_ref=(r->>'ticketId')::uuid where id=v_approval.id;
    update public.queue_events set actor_type='agent',
      metadata=metadata || jsonb_build_object('approvalId',v_approval.id,
        'approvedBy','browser')
      where ticket_id=(r->>'ticketId')::uuid and action='issue';
  end if;
  return r;
end $$;
revoke all on function private.issue_ticket_with_approval_at(
  uuid,bytea,uuid,text,bytea,uuid,bytea,text,timestamptz)
  from public, anon, authenticated, service_role;

create function public.create_issue_approval_hex(
  p_station_id uuid, p_browser_digest_hex text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  if p_browser_digest_hex !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  -- Same clock source as the write that later consumes the approval.
  v_now := private.lock_station_clock(p_station_id);
  if v_now is null then return jsonb_build_object('code','NOT_FOUND'); end if;
  return private.create_issue_approval_at(p_station_id,
    decode(p_browser_digest_hex,'hex'),v_now);
end $$;
revoke all on function public.create_issue_approval_hex(uuid,text) from public, anon, authenticated;
grant execute on function public.create_issue_approval_hex(uuid,text) to service_role;

create function public.issue_ticket_with_approval_hex(
  p_station_id uuid, p_browser_digest_hex text, p_approval_id uuid,
  p_idempotency_key text, p_fingerprint_hex text, p_ticket_id uuid,
  p_token_digest_hex text, p_key_version text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  if p_browser_digest_hex !~ '^[0-9a-f]{64}$' or p_fingerprint_hex !~ '^[0-9a-f]{64}$'
     or p_token_digest_hex !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  v_now := private.lock_station_clock(p_station_id);
  if v_now is null then return jsonb_build_object('code','NOT_FOUND'); end if;
  return private.issue_ticket_with_approval_at(p_station_id,
    decode(p_browser_digest_hex,'hex'),p_approval_id,p_idempotency_key,
    decode(p_fingerprint_hex,'hex'),p_ticket_id,decode(p_token_digest_hex,'hex'),
    p_key_version,v_now);
end $$;
revoke all on function public.issue_ticket_with_approval_hex(uuid,text,uuid,text,text,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.issue_ticket_with_approval_hex(uuid,text,uuid,text,text,uuid,text,text)
  to service_role;

-- ---------- Operations Agent / staff: publish an exact announcement ----------

create function private.create_announcement_approval_at(
  p_auth_user_id uuid, p_station_id uuid, p_text text, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare v_member record; v_id uuid; v_expires timestamptz := p_as_of + interval '120 seconds';
begin
  if p_text is null or btrim(p_text) = '' or char_length(p_text) > 500 then
    return jsonb_build_object('code','VALIDATION_ERROR');
  end if;
  select * into v_member from private.active_staff_membership(p_auth_user_id);
  if v_member.station_id is null or v_member.station_id <> p_station_id then
    return jsonb_build_object('code','FORBIDDEN');
  end if;
  insert into public.agent_approvals
    (station_id,actor_type,auth_user_id,action,parameters_digest,created_at,expires_at)
  values (p_station_id,'staff',p_auth_user_id,'publish_announcement',
    private.approval_digest('publish_announcement',p_station_id,p_text),p_as_of,v_expires)
  returning id into v_id;
  return jsonb_build_object('code','OK','approvalId',v_id,'action','publish_announcement',
    'text',p_text,'expiresAt',public.utc_iso(v_expires));
end $$;
revoke all on function private.create_announcement_approval_at(uuid,uuid,text,timestamptz)
  from public, anon, authenticated, service_role;

create function private.publish_announcement_at(
  p_auth_user_id uuid, p_approval_id uuid, p_text text,
  p_expected_version bigint, p_via_agent boolean, p_as_of timestamptz
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  v_member record;
  v_station public.stations%rowtype;
  v_approval public.agent_approvals%rowtype;
  v_announcement public.announcements%rowtype;
begin
  if p_approval_id is null or p_text is null or p_via_agent is null then
    return jsonb_build_object('code','APPROVAL_REQUIRED');
  end if;
  select * into v_member from private.active_staff_membership(p_auth_user_id);
  if v_member.station_id is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  select * into v_station from public.stations where id=v_member.station_id for no key update;
  select * into v_approval from public.agent_approvals
    where id=p_approval_id and station_id=v_station.id for update;
  -- The approval belongs to this staff user and to this exact text.
  if not found or v_approval.actor_type <> 'staff'
     or v_approval.auth_user_id <> p_auth_user_id
     or v_approval.action <> 'publish_announcement'
     or v_approval.parameters_digest
        <> private.approval_digest('publish_announcement',v_station.id,p_text) then
    return jsonb_build_object('code','APPROVAL_REQUIRED');
  end if;
  if v_approval.consumed_at is not null then
    -- A retried request for the same approval returns the original publication.
    select * into v_announcement from public.announcements where id=v_approval.consumed_ref;
    return jsonb_build_object('code','OK','replay',true,'announcement',jsonb_build_object(
      'id',v_announcement.id,'text',v_announcement.text,'status',v_announcement.status,
      'publishedAt',public.utc_iso(v_announcement.published_at)),
      'queueVersion',v_station.version);
  end if;
  if p_as_of >= v_approval.expires_at then
    return jsonb_build_object('code','APPROVAL_EXPIRED');
  end if;
  if p_expected_version is not null and p_expected_version <> v_station.version then
    return jsonb_build_object('code','CONFLICT','reason','STALE_VERSION');
  end if;
  update public.announcements set status='withdrawn',version=version+1,updated_at=p_as_of
    where station_id=v_station.id and status='published';
  insert into public.announcements
    (station_id,text,status,author_id,approver_id,created_at,published_at,updated_at)
  values (v_station.id,p_text,'published',p_auth_user_id,v_approval.auth_user_id,
    p_as_of,p_as_of,p_as_of)
  returning * into v_announcement;
  update public.agent_approvals set consumed_at=p_as_of,consumed_ref=v_announcement.id
    where id=v_approval.id;
  insert into public.queue_events(station_id,actor_type,actor_id,action,metadata,created_at)
  values (v_station.id,case when p_via_agent then 'agent' else 'staff' end,p_auth_user_id,
    'publish_announcement',jsonb_build_object('announcementId',v_announcement.id,
      'approvalId',v_approval.id),p_as_of);
  update public.stations set version=version+1,updated_at=p_as_of
    where id=v_station.id returning * into v_station;
  return jsonb_build_object('code','OK','replay',false,'announcement',jsonb_build_object(
    'id',v_announcement.id,'text',v_announcement.text,'status',v_announcement.status,
    'publishedAt',public.utc_iso(v_announcement.published_at)),
    'queueVersion',v_station.version);
end $$;
revoke all on function private.publish_announcement_at(uuid,uuid,text,bigint,boolean,timestamptz)
  from public, anon, authenticated, service_role;

create function public.create_announcement_approval(
  p_auth_user_id uuid, p_station_id uuid, p_text text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.lock_station_clock(p_station_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.create_announcement_approval_at(p_auth_user_id,p_station_id,p_text,v_now);
end $$;
revoke all on function public.create_announcement_approval(uuid,uuid,text)
  from public, anon, authenticated;
grant execute on function public.create_announcement_approval(uuid,uuid,text) to service_role;

create function public.publish_announcement(
  p_auth_user_id uuid, p_approval_id uuid, p_text text,
  p_expected_version bigint, p_via_agent boolean
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz;
begin
  v_now := private.staff_station_clock(p_auth_user_id);
  if v_now is null then return jsonb_build_object('code','FORBIDDEN'); end if;
  return private.publish_announcement_at(p_auth_user_id,p_approval_id,p_text,
    p_expected_version,p_via_agent,v_now);
end $$;
revoke all on function public.publish_announcement(uuid,uuid,text,bigint,boolean)
  from public, anon, authenticated;
grant execute on function public.publish_announcement(uuid,uuid,text,bigint,boolean)
  to service_role;
