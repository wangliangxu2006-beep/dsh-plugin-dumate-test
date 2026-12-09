// 数据表格：排序、勾选、空状态、加载骨架与键盘可达的行点击。
function zcRowIdOf(rowKey, row, index) {
  if (typeof rowKey === "function") {
    const value = rowKey(row, index);
    return value === undefined || value === null || value === "" ? `row-${index}` : String(value);
  }
  if (typeof rowKey === "string" && row && row[rowKey] !== undefined && row[rowKey] !== null) {
    return String(row[rowKey]);
  }
  return `row-${index}`;
}

function zcCellValue(column, row, index) {
  if (typeof column.render === "function") return column.render(row, index);
  if (typeof column.key === "string" && row && Object.prototype.hasOwnProperty.call(row, column.key)) {
    return row[column.key];
  }
  return "";
}

function DataTable(props) {
  const {
    columns = [],
    rows = [],
    rowKey = "id",
    selectable = false,
    selectedIds = [],
    onSelectChange,
    onRowClick,
    empty,
    loading = false,
    loadingRows = 5,
    sortKey,
    sortDirection = "asc",
    onSortChange,
    zcId = "table",
    className = "",
  } = props || {};

  const selectedSet = useMemo(() => {
    let source = [];
    if (Array.isArray(selectedIds)) source = selectedIds;
    else if (selectedIds && typeof selectedIds[Symbol.iterator] === "function") source = Array.from(selectedIds);
    return new Set(source.map(String));
  }, [selectedIds]);

  const allIds = rows.map((row, index) => zcRowIdOf(rowKey, row, index));
  const someSelected = allIds.some(id => selectedSet.has(id));
  const allSelected = allIds.length > 0 && allIds.every(id => selectedSet.has(id));
  const columnCount = columns.length + (selectable ? 1 : 0);

  const emitSelection = nextSet => {
    if (typeof onSelectChange !== "function") return;
    onSelectChange(allIds.filter(id => nextSet.has(id)));
  };

  const toggleAll = () => {
    const next = new Set(selectedSet);
    if (allSelected) allIds.forEach(id => next.delete(id));
    else allIds.forEach(id => next.add(id));
    emitSelection(next);
  };

  const toggleRow = id => {
    const next = new Set(selectedSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    emitSelection(next);
  };

  const handleSort = column => {
    if (!column.sortable || typeof onSortChange !== "function") return;
    const key = column.sortKey || column.key;
    const nextDirection = sortKey === key && sortDirection === "asc" ? "desc" : "asc";
    onSortChange(key, nextDirection);
  };

  const headCells = [];
  if (selectable) {
    headCells.push(h(
      "th",
      {
        key: "select",
        scope: "col",
        className: "zc-table__cell zc-table__cell--check",
      },
      h("input", {
        type: "checkbox",
        checked: allSelected,
        ref: element => {
          if (element) element.indeterminate = !allSelected && someSelected;
        },
        "aria-label": "全选当前列表",
        "data-zc-id": `${zcId}.selectAll`,
        onChange: toggleAll,
      }),
    ));
  }
  columns.forEach((column, index) => {
    const key = column.key === undefined ? `column-${index}` : column.key;
    const sorted = sortKey !== undefined && sortKey === (column.sortKey || column.key);
    const ariaSort = sorted
      ? (sortDirection === "desc" ? "descending" : "ascending")
      : "none";
    const headerContent = column.sortable
      ? h(
        "button",
        {
          type: "button",
          className: "zc-table__sort",
          "data-zc-id": `${zcId}.sort.${key}`,
          onClick: () => handleSort(column),
          title: `按${typeof column.title === "string" ? column.title : key}排序`,
        },
        column.title === undefined ? key : column.title,
        h(
          "span",
          { className: "zc-table__sort-mark", "aria-hidden": "true" },
          sorted ? (sortDirection === "desc" ? "降序" : "升序") : "",
        ),
      )
      : (column.title === undefined ? key : column.title);
    headCells.push(h(
      "th",
      {
        key,
        scope: "col",
        "aria-sort": column.sortable ? ariaSort : undefined,
        className: column.align === "right"
          ? "zc-table__cell zc-table__cell--num"
          : "zc-table__cell",
      },
      headerContent,
    ));
  });

  const renderCell = (column, row, index) => {
    const cellClass = ["zc-table__cell"];
    if (column.align === "right") cellClass.push("zc-table__cell--num");
    if (column.className) cellClass.push(column.className);
    return h(
      "td",
      { key: column.key === undefined ? `cell-${index}` : column.key, className: cellClass.join(" ") },
      zcCellValue(column, row, index),
    );
  };

  let bodyRows;
  if (loading) {
    const count = Math.max(1, Number(loadingRows) || 5);
    const statusRow = h(
      "tr",
      { key: "loading-status" },
      h("td", {
        colSpan: Math.max(1, columnCount), role: "status",
        className: "zc-table__empty-cell zc-muted",
      }, "正在载入列表…"),
    );
    bodyRows = [statusRow].concat(Array.from({ length: count }).map((unused, rowIndex) => h(
      "tr",
      { key: `skeleton-${rowIndex}`, className: "zc-table__skeleton-row" },
      selectable
        ? h("td", { className: "zc-table__cell zc-table__cell--check" }, h("span", { className: "zc-skeleton zc-skeleton--check" }))
        : null,
      columns.map((column, columnIndex) => h(
        "td",
        { key: column.key === undefined ? `skeleton-cell-${columnIndex}` : column.key, className: "zc-table__cell" },
        h("span", { className: "zc-skeleton" }),
      )),
    )));
  } else if (rows.length === 0) {
    bodyRows = h(
      "tr",
      null,
      h(
        "td",
        { colSpan: Math.max(1, columnCount), role: "status", className: "zc-table__empty-cell" },
        empty || h(Empty, { art: false, title: "暂无数据", description: "满足条件的数据会显示在这里。" }),
      ),
    );
  } else {
    bodyRows = rows.map((row, index) => {
      const id = zcRowIdOf(rowKey, row, index);
      const selected = selectedSet.has(id);
      const clickable = typeof onRowClick === "function";
      const rowClasses = ["zc-table__row"];
      if (selected) rowClasses.push("zc-is-selected");
      if (clickable) rowClasses.push("zc-is-clickable");
      return h(
        "tr",
        {
          key: id,
          className: rowClasses.join(" "),
          tabIndex: clickable ? 0 : undefined,
          "aria-selected": selectable ? selected : undefined,
          "data-zc-id": `${zcId}.row.${id}`,
          onClick: clickable ? () => onRowClick(row, index) : undefined,
          onKeyDown: clickable
            ? event => {
              if (event.key === "Enter" && event.target === event.currentTarget) {
                event.preventDefault();
                onRowClick(row, index);
              }
            }
            : undefined,
        },
        selectable
          ? h(
            "td",
            {
              className: "zc-table__cell zc-table__cell--check",
              onClick: event => event.stopPropagation(),
            },
            h("input", {
              type: "checkbox",
              checked: selected,
              "aria-label": `选择第 ${index + 1} 行`,
              "data-zc-id": `${zcId}.select.${id}`,
              onChange: () => toggleRow(id),
              onClick: event => event.stopPropagation(),
            }),
          )
          : null,
        columns.map((column, columnIndex) => renderCell(column, row, columnIndex)),
      );
    });
  }

  const classes = ["zc-table-wrap"];
  if (className) classes.push(className);
  return h(
    "div",
    { className: classes.join(" "), "data-zc-id": zcId },
    h(
      "table",
      {
        className: "zc-table",
        "aria-label": "数据列表",
        "aria-busy": loading ? "true" : undefined,
      },
      h(
        "colgroup",
        null,
        selectable ? h("col", { key: "select", style: { width: "44px" } }) : null,
        columns.map((column, index) => h("col", {
          key: column.key === undefined ? `col-${index}` : column.key,
          style: column.width === undefined
            ? undefined
            : { width: typeof column.width === "number" ? `${column.width}px` : column.width },
        })),
      ),
      h("thead", null, h("tr", null, headCells)),
      h("tbody", null, bodyRows),
    ),
  );
}
