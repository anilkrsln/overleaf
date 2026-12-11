// Modüller arası paylaşılan durum. app.js doldurur; diğer modüller okur.
export const S = {
  project: '', settings: {}, prefs: {}, currentFile: null,
  view: null, viewReadOnly: true,
  pdfView: null, lastLog: { issues: [], log: '' },
  // app.js tarafından atanan işlevler
  P: () => '', setStatus: () => {}, openFile: async () => {}, gotoLine: () => {}, loadTree: async () => {},
  compile: async () => {}, saveNow: async () => {}, reloadCurrent: async () => {}, refreshProjects: async () => {},
};
export const $ = (id) => document.getElementById(id);
