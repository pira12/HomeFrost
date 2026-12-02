// State the dashboard modules share. Kept in one object because modules can't reassign each other's variables.
export const $ = (id) => document.getElementById(id);

export const st = {
  data: null,        // the last /api/dashboard response
  widgetList: [],    // the last /api/widgets list
  editing: null,     // sortable instances while the layout is being edited
  // What edit mode changed so far, saved on Done.
  editState: { widgetOrder: [], widgetPages: {}, bookmarkPages: {}, groupPages: {}, groupSizes: {}, grids: {} },
  shownWidgetsKey: '', // what the widget section shows now; cleared to force a re-render
};
