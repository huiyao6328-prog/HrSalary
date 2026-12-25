-- 「部門主管」角色：先加列舉值（同一交易內不能使用新值，所以和下一支 migration 分開）
alter type public.member_role add value if not exists 'dept_manager';
