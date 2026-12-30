// The library kept in this browser, as the export file the desktop app and the command line import
// (docs/manual/export-and-import.md). The browser does not know the names of contexts, so the file lists none: an import
// keeps a prompt's context if the library has it, and otherwise uses the default one.
// An import replaces a prompt only with a later edit. When the edit time is not known (a starter prompt, or one kept by an
// older version), the file says a time long ago, so that prompt is added where it is missing and never replaces one.
const LONG_AGO = '2000-01-01T12:00:00.000Z';
const PromptProExport = {
  name: at => `promptpro-export-${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}.json`,

  text(prompts, at) {
    return JSON.stringify({
      format: 'promptpro-export',
      version: 1,
      exported_at: at.toISOString(),
      contexts: [],
      prompts: prompts.map(p => ({
        id: p.id,
        user_id: p.user_id || 'local',
        text: p.text,
        category: p.category || 'General',
        context_id: p.context_id || 'default',
        created_at: p.created_at || p.updated_at || LONG_AGO,
        updated_at: p.updated_at || LONG_AGO,
        is_favorite: !!p.is_favorite,
        last_used: p.last_used || null
      }))
    }, null, 2);
  }
};
