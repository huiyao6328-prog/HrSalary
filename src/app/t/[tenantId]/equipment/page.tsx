"use client";

import { useMemo } from "react";
import CrudTable from "@/components/CrudTable";
import { GridTable, GridTh, useGrid } from "@/components/DataGrid";
import { staffingLines } from "@/lib/equipment";
import { useI18n } from "@/lib/i18n";
import { useTenant } from "@/lib/tenant";
import { Row, codeName, toOptions, useRows } from "@/lib/useRows";

export default function EquipmentPage() {
  const tenant = useTenant();
  const { t, nameOf } = useI18n();
  const equipment = useRows("equipment", tenant.id, [{ column: "code" }]);
  const cells = useRows("work_cells", tenant.id, [{ column: "code" }]);
  const procs = useRows("processes", tenant.id, [{ column: "sequence_no" }, { column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const grid = useGrid();
  const loadError = [equipment, cells, procs, depts].map((x) => x.error).find(Boolean);

  const STATUS = [
    { value: "active", label: t("使用中", "In service") },
    { value: "maintenance", label: t("維修中", "Under maintenance") },
    { value: "idle", label: t("閒置", "Idle") },
    { value: "retired", label: t("報廢", "Retired") },
  ];
  const statusLabel = (v: string) => STATUS.find((s) => s.value === v)?.label ?? v;
  const procOptions = toOptions(procs.rows, codeName);
  const deptOptions = toOptions(depts.rows, codeName);
  const cellOptions = toOptions(cells.rows, codeName);
  const nameIn = (rows: Row[], id: string | null) => {
    const r = rows.find((x) => x.id === id);
    return r ? nameOf(r) : "—";
  };

  const lines = useMemo(() => staffingLines(equipment.rows, cells.rows), [equipment.rows, cells.rows]);
  const totalPeople = lines.reduce((s, l) => s + l.total, 0);
  const liveCount = equipment.rows.filter((e) => e.is_active && e.status !== "retired").length;
  const lineRows = grid.sortRows(
    lines.map((l) => ({
      ...l,
      dept: nameIn(depts.rows, l.departmentId),
      kind: l.cellId ? nameIn(cells.rows, l.cellId) : nameIn(procs.rows, l.processId),
    })),
    {
      dept: (l) => l.dept,
      kind: (l) => l.kind,
      count: (l) => l.machineCount,
      operators: (l) => l.operators,
      helpers: (l) => l.helpers,
      total: (l) => l.total,
    }
  );

  return (
    <>
      <h1>{t("機械設備", "Equipment")}</h1>
      <p className="muted">
        {t(
          "每一台機械各一筆。人力有兩種設定方式：單獨設定（操作員、幫手、一人可兼管幾台），或歸入「作業單元」由一組人輪流照顧不同類型的機械。報廢的機械請改狀態；被引用的請用「停用」。",
          "One record per machine. Staffing is either set per machine (operators, helpers, machines one operator can cover) or by a work cell whose people rotate across machines of different types. Mark old machines as retired; deactivate rather than delete."
        )}
      </p>
      {loadError && <p className="error">{loadError}</p>}
      <CrudTable
        table="equipment"
        rows={equipment.rows}
        reload={equipment.reload}
        addLabel={t("新增機械", "Add machine")}
        defaults={{ status: "active", operator_count: "1", helper_count: "0", machines_per_operator: "1" }}
        searchText={(r) => `${r.code} ${r.name} ${r.name_en ?? ""} ${r.asset_no ?? ""} ${r.brand ?? ""}`}
        searchPlaceholder={t("搜尋代碼、名稱、財產編號", "Search code, name, asset no.")}
        formColumns={4}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, placeholder: t("例如 OFFSET-01", "e.g. OFFSET-01") },
          { key: "asset_no", label: t("設備編號（財產編號）", "Asset no."), hideInList: true },
          { key: "__g1", label: "", gap: true },
          { key: "status", label: t("狀態", "Status"), type: "select", required: true, options: STATUS },

          { key: "process_id", label: t("類型（製程）", "Type (process)"), type: "select", options: procOptions },
          { key: "department_id", label: t("部門／課", "Department"), type: "select", options: deptOptions },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, placeholder: t("例如 平版印刷機 1 號", "e.g. Offset press No.1") },

          { key: "brand", label: t("廠牌", "Brand"), hideInList: true },
          { key: "purchase_date", label: t("購置日期", "Purchase date"), type: "date", hideInList: true },
          { key: "capacity", label: t("產能", "Capacity"), hideInList: true, placeholder: t("例如 12,000 張／小時", "e.g. 12,000 sheets/h"), hint: t("每小時或每班的產出量，寫上單位。", "Output per hour or shift; include the unit.") },
          { key: "__g2", label: "", gap: true },

          {
            key: "cell_id",
            label: t("作業單元", "Work cell"),
            type: "select",
            options: cellOptions,
            hint: t("選了作業單元，右邊的操作員、幫手、兼管台數就不再計入，人力改用作業單元自己的人數。", "If set, the staffing fields next to it are ignored and the work cell's own headcount is used."),
          },
          {
            key: "machines_per_operator",
            label: t("一人可兼管（台）", "Machines per operator"),
            type: "number",
            hideInList: true,
            hint: t("同類型機械，一位操作員可同時照顧幾台；每台占用的操作員 = 操作員 ÷ 這個數字。", "How many same-type machines one operator can cover at once; operators per machine = operators ÷ this number."),
          },
          { key: "operator_count", label: t("操作員（每台）", "Operators per machine"), type: "number", hideInList: true },
          { key: "helper_count", label: t("幫手（每台）", "Helpers per machine"), type: "number", hideInList: true },

          { key: "voltage", label: t("電壓", "Voltage"), hideInList: true, width: "s", placeholder: "380V" },
          { key: "power_kw", label: t("功率（kW）", "Power (kW)"), type: "number", hideInList: true, hint: t("額定功率，用來估算電費。", "Rated power, used for the electricity estimate.") },
          { key: "area_m2", label: t("機械占用面積（m²）", "Machine area (m²)"), type: "number", hideInList: true, hint: t("機械本身占的地面面積，不含走道。", "Floor area taken by the machine itself, aisles excluded.") },
          { key: "operating_area_m2", label: t("操作空間（m²）", "Operating area (m²)"), type: "number", hideInList: true, hint: t("操作員站立與作業需要的空間。", "Space the operator needs to work at the machine.") },

          { key: "building", label: t("廠房", "Building"), hideInList: true, width: "s" },
          { key: "floor", label: t("樓層", "Floor"), hideInList: true, width: "xs" },
          { key: "spec", label: t("規格", "Spec"), hideInList: true },
        ]}
      />

      <h2 style={{ marginTop: 28 }}>{t("機械建議人力", "Suggested staffing")}</h2>
      <p className="muted">
        {t(
          "單獨設定的機械：每台占用操作員 = 操作員 ÷ 一人可兼管台數，同部門、同類型加總後進位；幫手直接相加。作業單元用單元自己的人數。只計入使用中、未報廢的機械。這是建議編制，實際編制仍在「職位」頁設定。",
          "Per-machine staffing: operators ÷ machines per operator, summed per department and type and rounded up; helpers added. Work cells use their own headcount. Active, non-retired machines only. This is a suggestion; actual headcount is set on Positions."
        )}
      </p>
      <p>
        <b>
          {t(`${liveCount} 台機械，建議人力 ${totalPeople} 人`, `${liveCount} machines, ${totalPeople} people suggested`)}
        </b>
      </p>
      <GridTable grid={grid}>
        <thead>
          <tr>
            <GridTh grid={grid} id="dept">{t("部門／課", "Department")}</GridTh>
            <GridTh grid={grid} id="kind">{t("類型／作業單元", "Type / cell")}</GridTh>
            <GridTh grid={grid} id="count">{t("台數", "Machines")}</GridTh>
            <GridTh grid={grid} id="operators">{t("操作員", "Operators")}</GridTh>
            <GridTh grid={grid} id="helpers">{t("幫手", "Helpers")}</GridTh>
            <GridTh grid={grid} id="total">{t("合計", "Total")}</GridTh>
          </tr>
        </thead>
        <tbody>
          {lineRows.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                {t("還沒有機械。", "No machines yet.")}
              </td>
            </tr>
          )}
          {lineRows.map((l) => (
            <tr key={l.key}>
              <td>{l.dept}</td>
              <td>
                {l.kind}
                {l.cellId && <span className="badge info">{t("作業單元", "Cell")}</span>}
                <div className="muted">{l.codes.join(t("、", ", "))}</div>
              </td>
              <td>{l.machineCount}</td>
              <td>{l.operators}</td>
              <td>{l.helpers}</td>
              <td>
                <b>{l.total}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </GridTable>
    </>
  );
}
