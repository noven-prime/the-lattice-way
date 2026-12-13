import type { ActionDefinition } from "@the-lattice-way/core";

type Note = { id: string; text: string; public: boolean };
type NoteParams = { text: string };

const notes = new Map<string, Note>();

export const notesActions: ActionDefinition<unknown, unknown>[] = [
  {
    // Intentionally open: `public: true` is the escape hatch under default-deny.
    id: "createPublicNote",
    name: "Create public note",
    description: "Create a note anyone may create.",
    access: { public: true },
    execute: async (params) => {
      const { text } = params as NoteParams;
      const note: Note = { id: crypto.randomUUID(), text, public: true };
      notes.set(note.id, note);
      return note;
    },
  },
  {
    // No access policy at all, so a default-deny registry refuses to run it.
    id: "createPrivateNote",
    name: "Create private note",
    description: "Create a note. Has no access policy.",
    execute: async (params) => {
      const { text } = params as NoteParams;
      const note: Note = { id: crypto.randomUUID(), text, public: false };
      notes.set(note.id, note);
      return note;
    },
  },
];
