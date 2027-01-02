type Target = { isContentEditable?: boolean; tagName?: string } | null;

/** La personne est-elle en train d'écrire ? Les raccourcis se taisent alors. */
export const isTyping = (event: KeyboardEvent): boolean => {
  const t = event.target as Target;
  return !!t?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t?.tagName ?? "");
};
export const isSidebarShortcut = (event: KeyboardEvent): boolean => event.key === "b" && (event.metaKey || event.ctrlKey) && !event.defaultPrevented && !isTyping(event);
/** Ctrl ou Cmd + K : la recherche. */
export const isSearchShortcut = (event: KeyboardEvent): boolean => event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey);
