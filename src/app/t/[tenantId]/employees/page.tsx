"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import CrudTable, { FieldDef } from "@/components/CrudTable";
import EmployeeCsv from "@/components/EmployeeCsv";
import EmployeeProfilePanel from "@/components/EmployeeProfilePanel";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { useInlineAsk } from "@/components/InlineAsk";
import { GridTable, GridTh, useGrid } from "@/components/DataGrid";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, addDays, codeName, toOptions, today, useRows } from "@/lib/useRows";

const isCurrent = (a: Row, on = today()) => a.effective_from <= on && (!a.effective_to || a.effective_to >= on);

export default function EmployeesPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const [csvOpen, setCsvOpen] = useState(false);
  const buildings = useRows("buildings", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const { rows, loading, error, reload } = useRows("employees", tenant.id, [{ column: "employee_no" }]);
  const assignments = useRows("employee_assignments", tenant.id, [{ column: "effective_from", ascending: false }]);
  const positions = useRows("job_positions", tenant.id, [{ column: "code" }]);

  // 列表只顯示職稱，不帶編碼
  const positionName = (id: string) => {
    const p = positions.rows.find((x) => x.id === id);
    return p ? nameOf(p) : "—";
  };
  const [tab, setTab] = useState<"list" | "edit">("list");
  const [sel, setSel] = useState<string | null>(null); // null = 新增
  const [seq, setSeq] = useState(0);
  const selRow = sel ? rows.find((r) => r.id === sel) ?? null : null;
  const open = (r: Row | null) => {
    setSel(r?.id ?? null);
    setSeq((n) => n + 1);
    setTab("edit");
  };
  const tabBtn = (id: "list" | "edit", label: string, disabled = false) => (
    <button
      role="tab"
      aria-selected={tab === id}
      className={tab === id ? "primary" : ""}
      disabled={disabled}
      onClick={() => setTab(id)}
      style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
    >
      {label}
    </button>
  );


  const defaults = { hire_date: today(), employment_type: "regular" };
  const formLayout = [
    ["employee_no", "last_name", "middle_name", "first_name", "english_name", "email"],
    ["hire_date", "employment_type", "probation_end", "manager_employee_id", "work_building_id", "shift_type"],
  ];
  const fields: FieldDef[] = [
          { key: "employee_no", label: t("員工編號", "Employee no."), required: true, width: 10 },
          {
            key: "full_name",
            label: t("姓名", "Full name"),
            hideInForm: true,
            format: (r) => (
              <Link href={`/t/${tenant.id}/employees/${r.id}`} title={t("開啟個人頁", "Open profile")}>
                {r.full_name}
              </Link>
            ),
          },
          {
            key: "last_name",
            label: t("姓（Last name）", "Last name"),
            formLabel: t("姓", "Last name"),
            hideInList: true,
            width: 12,
            hint: t(
              "中文姓名：姓填「王」、名填「小明」，複姓如歐陽整個填在姓。英文姓名：Last name 填 Smith、First name 填 John。顯示姓名由三格自動組合。舊資料的整串姓名目前放在「名」，請人資逐筆拆開。",
              "Chinese: surname in Last name, given name in First name (compound surnames go entirely in Last name). Western: Smith / John. The display name is composed from the three boxes. Existing full names currently sit in First name; HR can split them one by one."
            ),
          },
          { key: "middle_name", label: t("中間名（Middle name）", "Middle name"), formLabel: t("中間名", "Middle"), hideInList: true, width: 12, hint: t("大部分人沒有，空白即可。", "Most people have none; leave blank.") },
          { key: "first_name", label: t("名（First name）", "First name"), formLabel: t("名", "First name"), required: true, hideInList: true, width: 12 },
          {
      key: "english_name",
      label: t("英文姓名／暱稱", "English name / nickname"),
      formLabel: t("英文姓名（自動）", "English name (auto)"),
      width: 18,
      computed: (f) => `${f.first_name ?? ""} ${f.last_name ?? ""}`.trim(),
      hint: t("自動等於「名＋姓」，不能手動修改。", "Always First name + Last name; not editable."),
    },
          { key: "email", label: t("公司 Email", "Work email"), hideInList: true, width: 22 },
          { key: "hire_date", label: t("到職日", "Hire date"), type: "date" },
          {
            key: "employment_type",
            label: t("僱用類型", "Employment type"),
            type: "select",
            required: true,
            width: 8,
            options: [
              { value: "regular", label: t("正職", "Regular") },
              { value: "contract", label: t("約聘", "Contract") },
              { value: "temp", label: t("臨時", "Temporary") },
              { value: "dispatch", label: t("派遣", "Dispatched") },
              { value: "intern", label: t("實習", "Intern") },
            ],
          },
          { key: "probation_end", label: t("試用期結束日", "Probation ends"), type: "date", hideInList: true },
          {
            key: "manager_employee_id",
            label: t("直屬主管", "Direct manager"),
            type: "select",
            hideInList: true,
            excludeSelf: true,
            width: 16,
            options: toOptions(rows, (e) => `${e.employee_no} ${e.full_name}`, (e) => e.status === "active"),
          },
          {
            key: "work_building_id",
            label: t("工作地點（廠房）", "Work site"),
            formLabel: t("工作地點", "Work site"),
            type: "select",
            hideInList: true,
            width: 10,
            options: toOptions(buildings.rows, (b) => nameOf(b), (b) => b.is_active),
            hint: t("選項來自「生產資源 → 廠房與樓層」。", "Options come from Production → Buildings & floors."),
          },
          {
            key: "shift_type",
            label: t("班別類型", "Shift type"),
            type: "select",
            hideInList: true,
            width: 8,
            options: [
              { value: "day", label: t("日班", "Day") },
              { value: "rotating", label: t("輪班", "Rotating") },
            ],
          },
          {
            key: "current_position",
            label: t("目前主要職位", "Current primary position"),
            hideInForm: true,
            format: (r) => {
              const a = assignments.rows.find((x) => x.employee_id === r.id && x.is_primary && isCurrent(x));
              if (a) return positionName(a.position_id);
              const next = assignments.rows
                .filter((x) => x.employee_id === r.id && x.is_primary && x.effective_from > today())
                .sort((x, y) => (x.effective_from < y.effective_from ? -1 : 1))[0];
              return next ? (
                <span className="muted">
                  {t(
                    `尚未生效（${next.effective_from} 起：${positionName(next.position_id)}）`,
                    `Not yet effective (from ${next.effective_from}: ${positionName(next.position_id)})`
                  )}
                </span>
              ) : (
                <span className="muted">{t("未任職", "Unassigned")}</span>
              );
            },
          },
        ];

  return (
    <>
      <h1>{t("員工與任職", "Employees & assignments")}</h1>
      <p className="muted">
        {t(
          "只存最少個資。員工離職請按「離職」，不要刪除；任職與製程負責人紀錄會自動結束。任職採歷史紀錄：調職是結束舊任職、新增新任職，薪資與績效才能回溯當時的職位。",
          "Only minimal personal data is stored. When someone leaves, use Leave instead of deleting; their assignments and process-owner records end automatically. Assignments keep history: a transfer ends the old assignment and adds a new one, so pay and performance can be traced to the position held at the time."
        )}
      </p>
      {(error || assignments.error || positions.error) && (
        <p className="error">{error || assignments.error || positions.error}</p>
      )}
      <div role="tablist" className="actions" style={{ marginBottom: 0 }}>
        {tabBtn("list", t("員工清單", "Employee list"))}
        {tabBtn(
          "edit",
          tab === "edit" ? `${t("員工資料", "Employee profile")}：${sel ? selRow?.full_name ?? "" : t("新增員工", "New employee")}` : t("員工資料", "Employee profile"),
          tab !== "edit"
        )}
      </div>
      <div style={{ borderTop: "2px solid var(--tab-line, #1f6b3a)", marginBottom: 12 }} />
      {tab === "edit" && (sel ? selRow : true) && (
        <>
          <CrudTable
            key={seq}
            table="employees"
            rows={rows}
            reload={reload}
            fields={fields}
            defaults={defaults}
            formLayout={formLayout}
            formOnly={{
              row: selRow,
              title: sel ? `${selRow?.employee_no ?? ""}　${selRow?.full_name ?? ""}` : t("新增員工", "Add employee"),
              onSaved: (id) => setSel(id),
              onCancel: () => setTab("list"),
            }}
          />
          {sel && selRow && (
            <>
              <EmployeeProfilePanel employeeId={selRow.id} />
              <PrivatePanel employee={selRow} />
              <AssignmentPanel
                employee={selRow}
                assignments={assignments.rows.filter((a) => a.employee_id === selRow.id)}
                positions={positions.rows}
                reload={assignments.reload}
              />
            </>
          )}
          {!sel && <p className="muted">{t("儲存後才能維護聯絡資料、身分證與任職紀錄。", "Save first; then you can maintain contact data, national ID and assignments.")}</p>}
        </>
      )}
      {tab === "list" && tenant.canEdit && (
        <>
          <div className="actions">
            <button onClick={() => setCsvOpen(!csvOpen)} aria-expanded={csvOpen}>
              {csvOpen ? t("收起匯入／匯出", "Hide import / export") : t("匯入／匯出 CSV", "Import / export CSV")}
            </button>
          </div>
          {csvOpen && <EmployeeCsv employees={rows} buildings={buildings.rows} ready={!loading && !buildings.loading} onDone={reload} />}
        </>
      )}
      {tab === "list" && (
      <CrudTable
        table="employees"
        rows={rows}
        reload={async () => {
          await reload();
          await assignments.reload();
        }}
        confirmDeactivate={(r) =>
          t(
            `確定將「${r.full_name}」設為離職？\n\n今天起，他的任職與製程負責人紀錄會自動結束。`,
            `Mark ${r.full_name} as left?\n\nTheir assignments and process-owner records will end automatically as of today.`
          )
        }
        addLabel={t("新增員工", "Add employee")}
        activeField={{
          key: "status",
          on: "active",
          off: "inactive",
          labels: {
            on: t("在職", "Employed"),
            off: t("離職", "Left"),
            deactivate: t("離職", "Leave"),
            activate: t("復職", "Rehire"),
          },
        }}
        openRow={open}
        fields={fields}
        defaults={defaults}
        formLayout={formLayout}
      />
      )}
    </>
  );
}

/** 身分證字號：另存在 employee_private，只有擁有者／管理者／人資讀得到（資料庫 RLS 擋；這裡也不顯示給其他角色） */
function PrivatePanel({ employee }: { employee: Row }) {
  const tenant = useTenant();
  const { t } = useI18n();
  const [value, setValue] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!tenant.canEdit) return;
    let live = true;
    supabase
      .from("employee_private")
      .select("national_id")
      .eq("employee_id", employee.id)
      .eq("tenant_id", tenant.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!live) return;
        if (error) setMsg(dbErrorMessage(error));
        else setValue((data?.national_id as string | null) ?? "");
      });
    return () => {
      live = false;
    };
  }, [employee.id, tenant.id, tenant.canEdit]);

  if (!tenant.canEdit) return null;
  const masked = value ? `${value.slice(0, 1)}＊＊＊＊＊＊${value.slice(-2)}` : t("（未填）", "(not set)");

  async function save() {
    setBusy(true);
    setMsg("");
    const id = draft.trim();
    const { error } = await supabase
      .from("employee_private")
      .upsert({ employee_id: employee.id, tenant_id: tenant.id, national_id: id || null }, { onConflict: "employee_id" });
    setBusy(false);
    if (error) return setMsg(dbErrorMessage(error));
    setValue(id);
    setEdit(false);
  }

  return (
    <div className="card" style={{ margin: "8px 0" }}>
      <b>{t("身分證／居留證號", "National ID")}</b>{" "}
      <span className="badge info">{t("敏感資料：僅擁有者、管理者、人資可見", "Sensitive: owner, admin and HR only")}</span>
      {msg && <p className="error">{msg}</p>}
      {value === null && !msg ? (
        <span className="muted"> {t("載入中…", "Loading…")}</span>
      ) : edit ? (
        <div className="actions" style={{ marginTop: 6 }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" aria-label={t("身分證字號", "National ID")} />
          <button className="primary" disabled={busy} onClick={save}>
            {t("儲存", "Save")}
          </button>
          <button disabled={busy} onClick={() => setEdit(false)}>
            {t("取消", "Cancel")}
          </button>
        </div>
      ) : (
        <span>
          {" "}
          <span className="mask">{masked}</span>{" "}
          <button
            onClick={() => {
              setDraft(value ?? "");
              setEdit(true);
            }}
          >
            {t("修改", "Edit")}
          </button>
        </span>
      )}
    </div>
  );
}

function AssignmentPanel({
  employee,
  assignments,
  positions,
  reload,
}: {
  employee: Row;
  assignments: Row[];
  positions: Row[];
  reload: () => Promise<void>;
}) {
  const tenant = useTenant();
  const { t } = useI18n();
  const [form, setForm] = useState<{ position_id: string; is_primary: boolean; effective_from: string; change_reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const { ask, panel, askRow } = useInlineAsk();

  const posLabel = (id: string) => {
    const p = positions.find((x) => x.id === id);
    return p ? `${codeName(p)}${p.is_active ? "" : t("（已停用）", " (inactive)")}` : "—";
  };
  const on = today();
  const stateOf = (a: Row) =>
    a.effective_from > on ? (
      <span className="badge info">{t("未來生效", "Upcoming")}</span>
    ) : isCurrent(a, on) ? (
      <span className="badge ok">{t("任職中", "Current")}</span>
    ) : (
      <span className="badge">{t("已結束", "Ended")}</span>
    );

  const grid = useGrid();
  const sortedAssignments = grid.sortRows(assignments, {
    position: (a) => posLabel(a.position_id),
    type: (a) => (a.is_primary ? 0 : 1),
    from: (a) => a.effective_from,
    to: (a) => a.effective_to,
    reason: (a) => a.change_reason,
    state: (a) => (a.effective_from > on ? 0 : isCurrent(a, on) ? 1 : 2),
  });

  async function endAssignment(a: Row) {
    const date = await ask(
      a.id,
      t(`結束「${posLabel(a.position_id)}」的任職。最後任職日：`, `End the assignment to ${posLabel(a.position_id)}. Last day:`),
      { input: true, inputType: "date", defaultValue: on }
    );
    if (date === null) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setMsg(t("日期格式應為 YYYY-MM-DD。", "Use the date format YYYY-MM-DD."));
    if (date < a.effective_from) return setMsg(t("結束日不能早於生效日。", "End date cannot be before the effective date."));
    setBusy(true);
    const { data, error } = await supabase
      .from("employee_assignments")
      .update({ effective_to: date })
      .eq("id", a.id)
      .eq("tenant_id", tenant.id)
      .select("id");
    if (error || !data?.length) setMsg(error ? dbErrorMessage(error) : t("沒有權限執行此操作。", "You do not have permission to do this."));
    else setMsg("");
    await reload();
    setBusy(false);
  }

  async function add() {
    if (!form) return;
    if (!form.position_id) return setMsg(t("請選擇職位。", "Select a position."));
    if (!form.effective_from) return setMsg(t("請填寫生效日。", "Enter an effective date."));
    setMsg("");

    const reason = form.change_reason.trim() || null;
    if (form.is_primary) {
      // 主要任職一律走 transfer_employee：資料庫會在同一個交易裡結束舊的主要任職（結束日 = 新生效日前一天）
      const open = assignments.find(
        (a) => a.is_primary && a.effective_from < form.effective_from && (!a.effective_to || a.effective_to >= form.effective_from)
      );
      if (
        open &&
        !(await ask(
          "form",
          t(
            `這位員工目前的主要任職是「${posLabel(open.position_id)}」，會自動結束（最後任職日 ${addDays(form.effective_from, -1)}）。確定調職？`,
            `The current primary assignment ${posLabel(open.position_id)} will end automatically (last day ${addDays(form.effective_from, -1)}). Continue?`
          ),
          { okLabel: t("確定調職", "Transfer") }
        ))
      )
        return;
      setBusy(true);
      const { error } = await supabase.rpc("transfer_employee", {
        p_employee_id: employee.id,
        p_position_id: form.position_id,
        p_effective_from: form.effective_from,
        p_reason: reason,
      });
      if (error) setMsg(dbErrorMessage(error));
      else setForm(null);
    } else {
      setBusy(true);
      const { error } = await supabase.from("employee_assignments").insert({
        tenant_id: tenant.id,
        employee_id: employee.id,
        position_id: form.position_id,
        is_primary: false,
        effective_from: form.effective_from,
        change_reason: reason,
      });
      if (error) setMsg(dbErrorMessage(error));
      else setForm(null);
    }
    await reload();
    setBusy(false);
  }

  return (
    <div>
      <div className="toolbar">
        <b>{t(`${employee.full_name} 的任職紀錄`, `Assignments of ${employee.full_name}`)}</b>
        {tenant.canEdit && !form && employee.status === "active" && (
          <button
            className="primary"
            onClick={() => {
              setMsg("");
              setForm({ position_id: "", is_primary: true, effective_from: on, change_reason: "" });
            }}
          >
            ＋ {t("新增任職／調職", "Add assignment / transfer")}
          </button>
        )}
      </div>

      {form && (
        <div className="card form">
          <div className="grid">
            <label>
              <span>
                {t("職位", "Position")}<em className="req">*</em>
              </span>
              <select value={form.position_id} onChange={(e) => setForm({ ...form, position_id: e.target.value })}>
                <option value="">{t("請選擇", "Select…")}</option>
                {positions
                  .filter((p) => p.is_active)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {codeName(p)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <span>
                {t("生效日", "Effective from")}<em className="req">*</em>
              </span>
              <input type="date" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
            </label>
            <label>
              <span>{t("任職類型", "Type")}</span>
              <select value={form.is_primary ? "1" : "0"} onChange={(e) => setForm({ ...form, is_primary: e.target.value === "1" })}>
                <option value="1">{t("主要任職", "Primary")}</option>
                <option value="0">{t("兼任", "Secondary")}</option>
              </select>
              <small className="muted">{t("同一時間只能有一個主要任職", "Only one primary assignment at a time")}</small>
            </label>
            <label>
              <span>{t("異動原因", "Reason")}</span>
              <input value={form.change_reason} placeholder={t("例如 新進、調職、升遷", "e.g. new hire, transfer, promotion")} onChange={(e) => setForm({ ...form, change_reason: e.target.value })} />
            </label>
          </div>
          {panel("form")}
          <div className="actions">
            <button className="primary" onClick={add} disabled={busy}>
              {busy ? t("儲存中…", "Saving…") : t("儲存", "Save")}
            </button>
            <button onClick={() => setForm(null)} disabled={busy}>
              {t("取消", "Cancel")}
            </button>
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}

      <GridTable grid={grid}>
        <thead>
          <tr>
            <GridTh grid={grid} id="position">{t("職位", "Position")}</GridTh>
            <GridTh grid={grid} id="type">{t("類型", "Type")}</GridTh>
            <GridTh grid={grid} id="from">{t("生效日", "Effective from")}</GridTh>
            <GridTh grid={grid} id="to">{t("結束日", "Effective to")}</GridTh>
            <GridTh grid={grid} id="reason">{t("異動原因", "Reason")}</GridTh>
            <GridTh grid={grid} id="state">{t("狀態", "Status")}</GridTh>
            <GridTh grid={grid} id="__actions" sortable={false} resizable={false} />
          </tr>
        </thead>
        <tbody>
          {assignments.length === 0 && (
            <tr>
              <td colSpan={7} className="muted">
                {t("尚無任職紀錄。", "No assignments yet.")}
              </td>
            </tr>
          )}
          {sortedAssignments.map((a) => (
            <Fragment key={a.id}>
            <tr>
              <td>{posLabel(a.position_id)}</td>
              <td>{a.is_primary ? t("主要", "Primary") : t("兼任", "Secondary")}</td>
              <td>{a.effective_from}</td>
              <td>{a.effective_to ?? "—"}</td>
              <td>{a.change_reason ?? "—"}</td>
              <td>{stateOf(a)}</td>
              <td className="row-actions">
                {tenant.canEdit && !a.effective_to && (
                  <button disabled={busy} onClick={() => endAssignment(a)}>
                    {t("結束任職", "End")}
                  </button>
                )}
              </td>
            </tr>
            {askRow(a.id, 7)}
            </Fragment>
          ))}
        </tbody>
      </GridTable>
    </div>
  );
}
