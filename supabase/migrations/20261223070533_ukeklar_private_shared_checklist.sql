create schema ukeklar_private;
revoke all on schema ukeklar_private from public, anon, authenticated;
grant usage on schema ukeklar_private to service_role;
create table ukeklar_private.room (
 id smallint primary key check(id=1),
 owner_hash text not null check(owner_hash ~ '^[0-9a-f]{64}$'),
 guest_hash text check(guest_hash ~ '^[0-9a-f]{64}$'),
 invite_hash text check(invite_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz,
 state jsonb,
 rev bigint not null default 0,
 catalog_rev bigint not null default 0
);
alter table ukeklar_private.room enable row level security;
revoke all on ukeklar_private.room from public, anon, authenticated;
grant select,update on ukeklar_private.room to service_role;

create or replace function public.ukeklar_command(p_action text,p_token_hash text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker
set search_path = pg_catalog
as $$
declare
 r ukeklar_private.room%rowtype;
 actor text;
 item jsonb;
 grp jsonb;
 person text;
 k text;
 new_checks jsonb := '{}'::jsonb;
 new_state jsonb;
begin
 if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error','unauthorized'); end if;
 select * into r from ukeklar_private.room where id=1 for update;
 if not found then return jsonb_build_object('error','unavailable'); end if;
 if p_action='join' then
   if r.invite_hash is null or r.invite_hash<>p_token_hash or r.expires_at is null or r.expires_at<now() or r.state is null then
     return jsonb_build_object('error','invalid_invite');
   end if;
   if coalesce(p_payload->>'guest_hash','') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error','invalid'); end if;
   update ukeklar_private.room set guest_hash=p_payload->>'guest_hash',invite_hash=null,expires_at=null where id=1;
   return jsonb_build_object('role','guest','state',r.state,'rev',r.rev,'catalog_rev',r.catalog_rev);
 end if;
 if p_token_hash=r.owner_hash then actor:='owner';
 elsif r.guest_hash is not null and p_token_hash=r.guest_hash then actor:='guest';
 else return jsonb_build_object('error','unauthorized'); end if;
 if p_action='read' then
   return jsonb_build_object('role',actor,'state',r.state,'rev',r.rev,'catalog_rev',r.catalog_rev);
 elsif p_action='init' and actor='owner' and r.state is null then
   new_state:=p_payload->'state';
   if jsonb_typeof(new_state) is distinct from 'object' then return jsonb_build_object('error','invalid'); end if;
   update ukeklar_private.room set state=new_state,rev=rev+1,catalog_rev=catalog_rev+1 where id=1 returning * into r;
 elsif r.state is null then return jsonb_build_object('error','not_initialized');
 elsif p_action='invite' and actor='owner' then
   if coalesce(p_payload->>'invite_hash','') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error','invalid'); end if;
   update ukeklar_private.room set invite_hash=p_payload->>'invite_hash',expires_at=now()+interval '24 hours' where id=1;
 elsif p_action='revoke' and actor='owner' then
   update ukeklar_private.room set guest_hash=null,invite_hash=null,expires_at=null where id=1;
 elsif p_action='check' then
   k:=p_payload->>'key';
   if k is null or not ((r.state->'checks') ? k) or jsonb_typeof(p_payload->'value') is distinct from 'boolean' then return jsonb_build_object('error','invalid_item'); end if;
   new_state:=jsonb_set(r.state,array['checks',k],p_payload->'value',false);
   update ukeklar_private.room set state=new_state,rev=rev+1 where id=1 returning * into r;
 elsif p_action='reset' then
   select coalesce(jsonb_object_agg(key,false),'{}'::jsonb) into new_checks from jsonb_each(r.state->'checks');
   new_state:=jsonb_set(r.state,array['checks'],new_checks,false);
   update ukeklar_private.room set state=new_state,rev=rev+1 where id=1 returning * into r;
 elsif p_action='edit' then
   if (p_payload->>'catalog_rev')::bigint is distinct from r.catalog_rev then
     return jsonb_build_object('error','conflict','state',r.state,'rev',r.rev,'catalog_rev',r.catalog_rev);
   end if;
   for grp in select value from jsonb_array_elements(p_payload->'groups') loop
    for item in select value from jsonb_array_elements(grp->'items') loop
     for person in select value from jsonb_array_elements_text(item->'people') loop
      k:=(item->>'id')||'_'||person;
      new_checks:=new_checks||jsonb_build_object(k,coalesce(r.state->'checks'->k,'false'::jsonb));
     end loop;
    end loop;
   end loop;
   new_state:=jsonb_build_object('groups',p_payload->'groups','checks',new_checks);
   update ukeklar_private.room set state=new_state,rev=rev+1,catalog_rev=catalog_rev+1 where id=1 returning * into r;
 else
   return jsonb_build_object('error','forbidden');
 end if;
 return jsonb_build_object('role',actor,'state',r.state,'rev',r.rev,'catalog_rev',r.catalog_rev);
end;
$$;
revoke all on function public.ukeklar_command(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.ukeklar_command(text,text,jsonb) to service_role;
