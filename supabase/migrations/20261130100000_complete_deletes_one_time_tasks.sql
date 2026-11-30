-- FB-004 (D40): no Done tab and no completion history.
-- * Completing a one-time task deletes it (its reminder_log rows go with it, on delete cascade).
-- * Repeating tasks keep only their latest two completions: the latest for "Last done" and Undo (it holds the due
--   date to restore), the one before so Undo can put "Last done" back. Older rows are removed on every completion.
-- * Existing data: completed one-time tasks are deleted; repeating tasks are pruned to their latest two completions.
-- complete_task keeps its signature and result shape (the route and clients are unchanged except that a one-time
-- completion now returns no completion id: there is nothing to undo on the server; Undo is a client-side delay).

create or replace function public.complete_task(
  p_task_id uuid,
  p_expected_due_date date default null,
  p_next_due_date date default null
)
returns table (completion_id uuid, due_date date, completed_at timestamptz, last_completed_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_task public.tasks%rowtype;
  v_today date;
  v_now timestamptz := now();
  v_completion_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select t.* into v_task
  from public.tasks t
  where t.id = p_task_id and private.task_visible(t.visibility, t.created_by, t.household_id)
  for update;
  if not found then
    raise exception 'task_not_found';
  end if;

  if v_task.kind = 'one_time' then
    -- Done means gone (D40). A task completed before this change is already done.
    if v_task.completed_at is not null then
      raise exception 'already_completed';
    end if;
    delete from public.tasks t where t.id = v_task.id;
    return query select null::uuid, v_task.due_date, v_now, v_task.last_completed_at;
    return;
  end if;

  if v_task.due_date is distinct from p_expected_due_date then
    raise exception 'stale_due_date';
  end if;
  select (v_now at time zone h.timezone)::date into v_today
  from public.households h where h.id = v_task.household_id;
  if p_next_due_date is null or p_next_due_date <= v_today then
    raise exception 'invalid_next_due_date';
  end if;

  insert into public.task_completions (task_id, household_id, completed_by, completed_at, due_date_at_completion)
  values (v_task.id, v_task.household_id, v_uid, v_now, v_task.due_date)
  returning id into v_completion_id;

  -- Keep the latest two completions only.
  delete from public.task_completions c
  where c.task_id = v_task.id
    and c.id not in (
      select k.id from public.task_completions k
      where k.task_id = v_task.id
      order by k.completed_at desc, k.id desc
      limit 2
    );

  update public.tasks t set due_date = p_next_due_date, last_completed_at = v_now where t.id = v_task.id;

  return query
  select v_completion_id, t.due_date, t.completed_at, t.last_completed_at
  from public.tasks t where t.id = v_task.id;
end;
$$;

-- Existing data.
delete from public.tasks where kind = 'one_time' and completed_at is not null;

delete from public.task_completions c
where c.id not in (
  select k.id from (
    select k2.id, row_number() over (partition by k2.task_id order by k2.completed_at desc, k2.id desc) as n
    from public.task_completions k2
  ) k
  where k.n <= 2
);
