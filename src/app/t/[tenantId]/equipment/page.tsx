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
  const buildings = useRows("buildings", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const floors = useRows("building_floors", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const units = useRows("capacity_units", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const cells = useRows("work_cells", tenant.id, [{ column: "code" }]);
  const procs = useRows("processes", tenant.id, [{ column: "sequence_no" }, { column: "code" }]);
  const depts = useRows("departments", tenant.id, [{ column: "sort_order" }, { column: "code" }]);
  const grid = useGrid();
  const loadError = [equipment, cells, procs, depts, buildings, floors, units].map((x) => x.error).find(Boolean);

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
  const buildingOptions = toOptions(buildings.rows, (b) => nameOf(b), (b) => b.is_active);
  const unitOptions = toOptions(units.rows, (u) => u.code, (u) => u.is_active);
  const floorOptions = (buildingId: string) =>
    floors.rows.filter((f) => f.building_id === buildingId).map((f) => ({ value: f.id, label: nameOf(f), inactive: !f.is_active }));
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
        formLayout={[
          ["code", "asset_no", "status", "process_id", "department_id"],
          ["name", "brand", "purchase_date", "capacity_qty", "capacity_unit_id"],
          ["cell_id", "machines_per_operator", "operator_count", "helper_count", "voltage", "power_kw"],
          ["area_m2", "operating_area_m2", "building_id", "floor_id", "spec"],
        ]}
        fields={[
          { key: "code", label: t("代碼", "Code"), required: true, width: 12, placeholder: "OFF-01" },
          { key: "asset_no", label: t("設備編號（財產編號）", "Asset no."), formLabel: t("設備編號", "Asset no."), hint: t("公司財產帳上的編號，同一家公司不能重複。", "The company asset-register number; unique within the company."), hideInList: true, width: 12 },
          { key: "status", label: t("狀態", "Status"), type: "select", required: true, options: STATUS, width: 8 },
          { key: "process_id", label: t("類型（製程）", "Type (process)"), formLabel: t("製程", "Process"), hint: t("這台機械屬於哪個製程；建議人力依「部門＋類型」加總。", "Which process the machine belongs to; suggested staffing is summed per department and type."), type: "select", options: procOptions, width: 10 },
          { key: "department_id", label: t("部門／課", "Department"), type: "select", options: deptOptions, width: 10 },
          { key: "name", label: t("名稱", "Name"), required: true, bilingual: true, width: 24, placeholder: t("例如 平版印刷機 1 號", "e.g. Offset press No.1") },
          { key: "brand", label: t("廠牌", "Brand"), hideInList: true, width: 10 },
          { key: "purchase_date", label: t("購置日期", "Purchase date"), type: "date", hideInList: true, width: 14 },
          { key: "capacity_qty", label: t("產能", "Capacity"), type: "number", hideInList: true, width: 8, hint: t("每個單位時間的產出量，右邊選單位；單位可到「設定 → 產能單位」增減。", "Output per unit of time; pick the unit on the right. Units are managed under Settings → Capacity units.") },
          { key: "capacity_unit_id", label: t("產能單位", "Capacity unit"), formLabel: t("單位", "Unit"), type: "select", options: unitOptions, hideInList: true, width: 10 },
          {
            key: "cell_id",
            label: t("作業單元", "Work cell"),
            type: "select",
            options: cellOptions,
            width: 10,
            hint: t("選了作業單元，右邊的兼管台數、操作員、幫手就不再計入，人力改用作業單元自己的人數。", "If set, the staffing fields next to it are ignored and the work cell's own headcount is used."),
          },
          {
            key: "machines_per_operator",
            label: t("一人可兼管（台）", "Machines per operator"),
            formLabel: t("兼管台", "Covers"),
            type: "number",
            hideInList: true,
            width: 6,
            hint: t("同類型機械，一位操作員可同時照顧幾台；每台占用的操作員 = 操作員 ÷ 這個數字。", "How many same-type machines one operator can cover at once; operators per machine = operators ÷ this number."),
          },
          { key: "operator_count", label: t("操作員（每台）", "Operators per machine"), formLabel: t("操作員", "Operators"), hint: t("每台機械需要幾位操作員。", "Operators needed per machine."), type: "number", hideInList: true, width: 6 },
          { key: "helper_count", label: t("幫手（每台）", "Helpers per machine"), formLabel: t("幫手", "Helpers"), hint: t("每台機械需要幾位幫手，直接相加，不除以兼管台數。", "Helpers needed per machine; added directly, not divided by the coverage number."), type: "number", hideInList: true, width: 6 },
          { key: "voltage", label: t("電壓", "Voltage"), hideInList: true, width: 8, placeholder: "380V" },
          { key: "power_kw", label: t("功率（kW）", "Power (kW)"), formLabel: "kW", hint: t("額定功率，用來估算電費。", "Rated power, used for the electricity estimate."), type: "number", hideInList: true, width: 6 },
          { key: "area_m2", label: t("機械占用面積（m²）", "Machine area (m²)"), formLabel: t("占用m²", "Area m²"), hint: t("機械本身占的地面面積，不含走道。", "Floor area taken by the machine itself, aisles excluded."), type: "number", hideInList: true, width: 6 },
          { key: "operating_area_m2", label: t("操作空間（m²）", "Operating area (m²)"), formLabel: t("操作m²", "Work m²"), hint: t("操作員站立與作業需要的空間。", "Space the operator needs to work at the machine."), type: "number", hideInList: true, width: 6 },
          { key: "building_id", label: t("廠房", "Building"), type: "select", options: buildingOptions, hideInList: true, width: 10, resetKeys: ["floor_id"], hint: t("廠房與樓層在「設定 → 廠房與樓層」管理。", "Buildings and floors are managed under Settings → Buildings & floors.") },
          { key: "floor_id", label: t("樓層", "Floor"), type: "select", hideInList: true, width: 8, optionsFn: (f) => floorOptions(f.building_id) },
          { key: "spec", label: t("規格", "Spec"), hideInList: true, width: 16 },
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
