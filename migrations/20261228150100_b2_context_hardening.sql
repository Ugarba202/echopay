-- B2 follow-up: make context helper search paths explicit for the local
-- migration already applied during development and for future drift checks.

ALTER FUNCTION public.current_demo_session_id()
  SET search_path = pg_catalog;

ALTER FUNCTION public.current_demo_actor_id()
  SET search_path = pg_catalog;

ALTER FUNCTION public.current_demo_role()
  SET search_path = pg_catalog;
