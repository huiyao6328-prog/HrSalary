"use client";

import { createContext, useContext } from "react";

export type MemberRole = "owner" | "admin" | "hr" | "approver" | "dept_manager" | "viewer";

export type TenantInfo = {
  id: string;
  name: string;
  slug: string;
  role: MemberRole;
  /** 目前登入者的 user id */
  userId: string;
  /** 可管理成員（owner/admin；admin 不能管理 owner/admin） */
  canManageMembers: boolean;
  /** 可新增、編輯、停用主檔（對應資料庫 insert 權限：owner/admin/hr） */
  canEdit: boolean;
  /** 可核准版本化設定（owner/admin/approver） */
  canApprove: boolean;
};

export const ROLE_LABELS: Record<MemberRole, [zh: string, en: string]> = {
  owner: ["擁有者", "Owner"],
  admin: ["管理員", "Admin"],
  hr: ["人資", "HR"],
  approver: ["核准者", "Approver"],
  dept_manager: ["部門主管", "Department manager"],
  viewer: ["檢視者", "Viewer"],
};

export const TenantContext = createContext<TenantInfo | null>(null);

export function useTenant(): TenantInfo {
  const t = useContext(TenantContext);
  if (!t) throw new Error("useTenant must be used inside a tenant layout");
  return t;
}

export function rolePermissions(role: MemberRole) {
  return {
    canEdit: ["owner", "admin", "hr"].includes(role),
    canApprove: ["owner", "admin", "approver"].includes(role),
    canManageMembers: ["owner", "admin"].includes(role),
  };
}
