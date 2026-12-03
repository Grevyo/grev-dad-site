// A GrevOS screen's shared lists, on grev.dad. The screen sends all of them when they change; what is added or ticked
// here goes back through its inbox, and shows here straight away.
const ID_RE = /^[0-9a-f]{1,40}$/i;

export type ListItem = { id: string; text: string; done: boolean };
export type SharedList = { id: string; name: string; icon: string; items: ListItem[] };
export type ListChange = { list: string; item?: string; done?: boolean; text?: string };

type Json = Record<string, unknown>;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : '');
const objects = (value: unknown, max: number): Json[] =>
  (Array.isArray(value) ? value.slice(0, max) : []).filter((v): v is Json => !!v && typeof v === 'object');

export function readLists(value: unknown): SharedList[] {
  return objects(value, 30).map(l => ({
    id: text(l.id, 40), name: text(l.name, 60), icon: text(l.icon, 16),
    items: objects(l.items, 200).map(i => ({ id: text(i.id, 40), text: text(i.text, 200), done: i.done === true })),
  }));
}

/** An item to add ({list, text}) or tick ({list, item, done}), or null. */
export function readChange(input: Json): ListChange | null {
  const list = text(input.list, 40);
  if (!ID_RE.test(list)) return null;
  const added = text(input.text, 120);
  if (added) return { list, text: added };
  const item = text(input.item, 40);
  return ID_RE.test(item) && typeof input.done === 'boolean' ? { list, item, done: input.done } : null;
}

/** The lists with changes the screen hasn't collected yet. Items it hasn't given an id can't be ticked. */
export function withChanges(lists: SharedList[], changes: ListChange[]): SharedList[] {
  for (const change of changes) {
    const items = lists.find(l => l.id === change.list)?.items;
    if (!items) continue;
    if (change.text) {
      const same = items.find(i => i.text.toLowerCase() === change.text?.toLowerCase());
      if (same) same.done = false;
      else items.unshift({ id: '', text: change.text, done: false });
    } else {
      const item = items.find(i => i.id === change.item);
      if (item) item.done = change.done === true;
    }
  }
  return lists;
}
