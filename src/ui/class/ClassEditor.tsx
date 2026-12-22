import { useState, useCallback, useMemo } from "react";
import { parseClassDiagram } from "../../core/class/parser";
import { generateClassDiagram } from "../../core/class/generator";
import { EditorShell, type SourceEditOutcome } from "../EditorShell";
import { useT } from "../EditorHostContext";
import { OBJECT_CSS_CLASS } from "../../core/class/ir-types";
import { objectValueLines } from "../../core/class/objects";
import type {
  ClassDiagramItem,
  ClassNote,
  ClassRelation,
  RawItem,
  Visibility,
} from "../../core/class/ir-types";

interface Props {
  /** Mermaid block body (without fences, GUI metadata already stripped). */
  initialSource: string;
  onSave: (newSource: string) => void | Promise<void>;
  onCancel: () => void;
  renderMermaid?: (source: string) => Promise<string>;
}

// UI-internal class state (richer than IR for easier editing)
interface ClassState {
  id: string;
  name: string;
  annotation: string;
  /** Display label (`class Name["label"]`); undefined = none. */
  label?: string;
  /** `:::cssClass`; OBJECT_CSS_CLASS turns the card into a UML object. */
  cssClass?: string;
  /**
   * Objects only: class whose attributes pre-filled `members`. Cleared as soon
   * as the user edits a value, so later type changes never overwrite input.
   */
  autoFrom?: string;
  members: Array<{ id: string; visibility: Visibility; text: string; isMethod: boolean }>;
}

const isObject = (c: Pick<ClassState, "cssClass">) => c.cssClass === OBJECT_CSS_CLASS;

/** Split an object label `name : Type` into its parts. */
const splitObjectLabel = (label: string | undefined): { name: string; type: string } | null => {
  if (label === undefined) return null;
  const m = /^(.*?)\s*:\s*(.*)$/.exec(label);
  return m ? { name: m[1], type: m[2] } : { name: label, type: "" };
};

const objectLabel = (name: string, type: string) => (type ? `${name} : ${type}` : name);

let _idCounter = 0;
const uid = () => String(++_idCounter);

const ANNOTATIONS = ["", "interface", "abstract", "service", "enumeration"];

const RELATION_TYPES = [
  { sym: "<|--", label: "<|-- inheritance" },
  { sym: "--|>", label: "--|> inheritance" },
  { sym: "*--", label: "*-- composition" },
  { sym: "--*", label: "--* composition" },
  { sym: "o--", label: "o-- aggregation" },
  { sym: "--o", label: "--o aggregation" },
  { sym: "-->", label: "--> association" },
  { sym: "<--", label: "<-- association" },
  { sym: "--",  label: "-- link" },
  { sym: "..>", label: "..> dependency" },
  { sym: "<..", label: "<.. dependency" },
  { sym: "..|>", label: "..|> realization" },
  { sym: "..",  label: ".. realization" },
];

const VISIBILITIES: Array<{ v: Visibility; label: string }> = [
  { v: "+", label: "+ public" },
  { v: "-", label: "- private" },
  { v: "#", label: "# protected" },
  { v: "~", label: "~ package" },
  { v: "",  label: "  (none)" },
];

// ---------------------------------------------------------------------------
// Initialise structured state from parsed IR
// ---------------------------------------------------------------------------
const initState = (items: ClassDiagramItem[]) => {
  const classMap = new Map<string, ClassState>();
  const relations: ClassRelation[] = [];
  const notes: ClassNote[] = [];
  const rawItems: RawItem[] = [];

  for (const item of items) {
    if (item.type === "class") {
      if (!classMap.has(item.name)) {
        classMap.set(item.name, {
          id: uid(),
          name: item.name,
          annotation: item.annotation ?? "",
          label: item.label,
          cssClass: item.cssClass,
          members: [],
        });
      } else {
        const existing = classMap.get(item.name)!;
        if (item.annotation) existing.annotation = item.annotation;
        if (item.label !== undefined) existing.label = item.label;
        if (item.cssClass) existing.cssClass = item.cssClass;
      }
    } else if (item.type === "member") {
      if (!classMap.has(item.className)) {
        classMap.set(item.className, { id: uid(), name: item.className, annotation: "", members: [] });
      }
      classMap.get(item.className)!.members.push({ id: uid(), visibility: item.visibility, text: item.text, isMethod: item.isMethod });
    } else if (item.type === "relation") {
      relations.push(item);
    } else if (item.type === "note") {
      notes.push(item);
    } else if (item.type === "raw") {
      rawItems.push(item);
    }
  }

  return { classes: Array.from(classMap.values()), relations, notes, rawItems };
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export const ClassEditor = ({ initialSource, onSave, onCancel, renderMermaid }: Props) => {
  const t = useT();
  const parsed = parseClassDiagram(initialSource);
  const init = parsed.ok ? initState(parsed.ir.items) : { classes: [], relations: [], notes: [], rawItems: [] };

  const [classes, setClasses] = useState<ClassState[]>(init.classes);
  const [relations, setRelations] = useState<ClassRelation[]>(init.relations);
  const [notes, setNotes] = useState<ClassNote[]>(init.notes);
  // rawItems used to be a const captured at mount; it is now state so source-pane
  // edits that introduce unsupported syntax round-trip cleanly via `rawLines`.
  const [rawItems, setRawItems] = useState<RawItem[]>(init.rawItems);
  const [saving, setSaving] = useState(false);

  const classNames = classes.map((c) => c.name);

  // Build IR and generate source
  const currentSource = useMemo(() => {
    const items: ClassDiagramItem[] = [];
    for (const cls of classes) {
      items.push({
        type: "class",
        name: cls.name,
        annotation: cls.annotation || undefined,
        label: cls.label,
        cssClass: cls.cssClass || undefined,
      });
      for (const m of cls.members) {
        items.push({ type: "member", className: cls.name, visibility: m.visibility, text: m.text, isMethod: m.isMethod });
      }
    }
    for (const rel of relations) items.push(rel);
    for (const note of notes) items.push(note);
    for (const raw of rawItems) items.push(raw);
    return generateClassDiagram({ kind: "classDiagram", items });
  }, [classes, relations, notes, rawItems]);

  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try { await onSave(currentSource); }
    finally { setSaving(false); }
  }, [saving, currentSource, onSave]);

  const handleSourceEdit = useCallback((next: string): SourceEditOutcome => {
    const outcome = parseClassDiagram(next);
    if (!outcome.ok) return { ok: false, error: outcome.message };
    const re = initState(outcome.ir.items);
    setClasses(re.classes);
    setRelations(re.relations);
    setNotes(re.notes);
    setRawItems(re.rawItems);
    return { ok: true };
  }, []);

  // --- Class mutations ---
  const addClass = () => {
    setClasses((prev) => [...prev, { id: uid(), name: `Class${prev.length + 1}`, annotation: "", members: [] }]);
  };

  const addObject = () => {
    setClasses((prev) => {
      const name = `object${prev.filter(isObject).length + 1}`;
      return [...prev, { id: uid(), name, annotation: "", label: objectLabel(name, ""), cssClass: OBJECT_CSS_CLASS, members: [] }];
    });
  };

  const deleteClass = (id: string) => setClasses((prev) => prev.filter((c) => c.id !== id));

  const updateClass = (id: string, patch: Partial<Pick<ClassState, "name" | "annotation" | "label" | "cssClass">>) => {
    setClasses((prev) => prev.map((c) => c.id === id ? { ...c, ...patch } : c));
  };

  /** Rename a class; an object's label follows when it still starts with the old name. */
  const renameClass = (cls: ClassState, name: string) => {
    const parts = isObject(cls) ? splitObjectLabel(cls.label) : null;
    if (parts && parts.name === cls.name) {
      updateClass(cls.id, { name, label: objectLabel(name, parts.type) });
    } else {
      updateClass(cls.id, { name });
    }
  };

  /**
   * Set an object's class. While the object has no values of its own, its
   * values are pre-filled from the attributes of that class (if it exists).
   */
  const setObjectType = (cls: ClassState, type: string) => {
    const parts = splitObjectLabel(cls.label);
    const label = objectLabel(parts?.name || cls.name, type.trim());
    const source = classes.find((c) => !isObject(c) && c.name === type.trim());
    const prefill = cls.members.length === 0 || cls.autoFrom !== undefined;
    setClasses((prev) =>
      prev.map((c) => {
        if (c.id !== cls.id) return c;
        if (!prefill) return { ...c, label };
        const lines = source ? objectValueLines(source.members) : [];
        return {
          ...c,
          label,
          autoFrom: lines.length > 0 ? source!.name : undefined,
          members: lines.map((text) => ({ id: uid(), visibility: "" as Visibility, text, isMethod: false })),
        };
      }),
    );
  };

  /** Switch a card between class and UML object (instance). */
  const setKind = (cls: ClassState, kind: "class" | "object") => {
    if (kind === "object") {
      updateClass(cls.id, {
        cssClass: OBJECT_CSS_CLASS,
        annotation: "",
        label: cls.label ?? objectLabel(cls.name, ""),
      });
    } else {
      const parts = splitObjectLabel(cls.label);
      const derived = parts !== null && parts.name === cls.name;
      updateClass(cls.id, { cssClass: undefined, label: derived ? undefined : cls.label });
    }
  };

  const addMember = (classId: string) => {
    setClasses((prev) =>
      prev.map((c) =>
        c.id === classId
          ? {
              ...c,
              autoFrom: undefined,
              members: [
                ...c.members,
                isObject(c)
                  ? { id: uid(), visibility: "", text: "attribute = value", isMethod: false }
                  : { id: uid(), visibility: "+", text: "attribute", isMethod: false },
              ],
            }
          : c,
      ),
    );
  };

  const updateMember = (classId: string, memberId: string, patch: Partial<ClassState["members"][0]>) => {
    setClasses((prev) =>
      prev.map((c) =>
        c.id === classId
          ? { ...c, autoFrom: undefined, members: c.members.map((m) => m.id === memberId ? { ...m, ...patch } : m) }
          : c,
      ),
    );
  };

  const deleteMember = (classId: string, memberId: string) => {
    setClasses((prev) =>
      prev.map((c) =>
        c.id === classId ? { ...c, autoFrom: undefined, members: c.members.filter((m) => m.id !== memberId) } : c,
      ),
    );
  };

  // --- Relation mutations ---
  const addRelation = () => {
    const from = classNames[0] ?? "ClassA";
    const to = classNames[1] ?? "ClassB";
    setRelations((prev) => [...prev, { type: "relation", from, to, relation: "<|--" }]);
  };

  const updateRelation = (idx: number, patch: Partial<ClassRelation>) => {
    setRelations((prev) => prev.map((r, i) => i === idx ? { ...r, ...patch } : r));
  };

  const deleteRelation = (idx: number) => setRelations((prev) => prev.filter((_, i) => i !== idx));

  // --- Note mutations ---
  const addNote = () => setNotes((prev) => [...prev, { type: "note", text: "" }]);
  const updateNote = (idx: number, patch: Partial<ClassNote>) => {
    setNotes((prev) => prev.map((n, i) => i === idx ? { ...n, ...patch } : n));
  };
  const deleteNote = (idx: number) => setNotes((prev) => prev.filter((_, i) => i !== idx));

  const plainClasses = classes.filter((c) => !isObject(c));
  const objects = classes.filter(isObject);

  const renderCard = (cls: ClassState) => (
    <div key={cls.id} className="mge-cls-card">
      {/* Class header */}
      <div className="mge-cls-card-header">
        <select
          className="mge-seq-select mge-cls-kind-select"
          value={isObject(cls) ? "object" : "class"}
          onChange={(e) => setKind(cls, e.target.value as "class" | "object")}
          title="class or object (instance)"
        >
          <option value="class">class</option>
          <option value="object">object</option>
        </select>
        <input
          className={isObject(cls) ? "mge-seq-input mge-cls-object-name" : "mge-seq-input"}
          value={cls.name}
          onChange={(e) => renameClass(cls, e.target.value)}
          placeholder={isObject(cls) ? "objectName" : "ClassName"}
        />
        {isObject(cls) ? (
          <>
            <span className="mge-seq-row-label">:</span>
            <input
              className="mge-seq-input"
              list={`mge-cls-types-${cls.id}`}
              value={splitObjectLabel(cls.label)?.type ?? ""}
              onChange={(e) => setObjectType(cls, e.target.value)}
              placeholder="ClassName"
            />
            <datalist id={`mge-cls-types-${cls.id}`}>
              {plainClasses.map((c) => <option key={c.id} value={c.name} />)}
            </datalist>
          </>
        ) : (
          <select
            className="mge-seq-select"
            value={cls.annotation}
            onChange={(e) => updateClass(cls.id, { annotation: e.target.value })}
          >
            {ANNOTATIONS.map((a) => (
              <option key={a} value={a}>{a ? `<<${a}>>` : "(annotation)"}</option>
            ))}
          </select>
        )}
        <button className="mge-seq-btn mge-seq-btn-sm mge-seq-btn-danger" onClick={() => deleteClass(cls.id)}>×</button>
      </div>
      {/* Members */}
      {cls.members.map((m) => (
        <div key={m.id} className="mge-cls-member-row">
          {!isObject(cls) && (
            <select
              className="mge-seq-select mge-cls-vis-select"
              value={m.visibility}
              onChange={(e) => updateMember(cls.id, m.id, { visibility: e.target.value as Visibility })}
            >
              {VISIBILITIES.map(({ v, label }) => <option key={v} value={v}>{label}</option>)}
            </select>
          )}
          <input
            className="mge-seq-input mge-seq-input-wide"
            value={m.text}
            onChange={(e) => {
              const text = e.target.value;
              updateMember(cls.id, m.id, { text, isMethod: text.includes("(") });
            }}
            placeholder={isObject(cls) ? "attribute = value" : "type name  or  method()"}
          />
          <button className="mge-seq-btn mge-seq-btn-sm mge-seq-btn-danger" onClick={() => deleteMember(cls.id, m.id)}>×</button>
        </div>
      ))}
      {/* Add member footer */}
      <div className="mge-cls-card-footer">
        <button className="mge-seq-btn mge-seq-btn-sm" onClick={() => addMember(cls.id)}>
          {isObject(cls) ? "+ value" : "+ member"}
        </button>
      </div>
    </div>
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <EditorShell
      diagramKind="classDiagram"
      currentSource={currentSource}
      onSave={handleSave}
      onCancel={onCancel}
      saving={saving}
      renderMermaid={renderMermaid}
      onSourceEdit={handleSourceEdit}
    >
      <div className="mge-seq-body">

        {/* ── Classes ── */}
        <section className="mge-seq-section">
          <div className="mge-seq-section-header">
            <span className="mge-seq-section-title">Classes</span>
            <div className="mge-seq-add-btns">
              <button className="mge-seq-btn mge-seq-btn-sm" onClick={addClass}>+ class</button>
            </div>
          </div>
          {plainClasses.length === 0 && <p className="mge-seq-empty">{t.classDiagram.classesEmpty}</p>}
          {plainClasses.map(renderCard)}
        </section>

        {/* ── Objects (UML instances, `:::object`) ── */}
        <section className="mge-seq-section">
          <div className="mge-seq-section-header">
            <span className="mge-seq-section-title">Objects</span>
            <div className="mge-seq-add-btns">
              <button className="mge-seq-btn mge-seq-btn-sm" onClick={addObject}>+ object</button>
            </div>
          </div>
          {objects.length === 0 && <p className="mge-seq-empty">{t.classDiagram.objectsEmpty}</p>}
          {objects.map(renderCard)}
        </section>

        {/* ── Relations ── */}
        <section className="mge-seq-section">
          <div className="mge-seq-section-header">
            <span className="mge-seq-section-title">Relations</span>
            <div className="mge-seq-add-btns">
              <button className="mge-seq-btn mge-seq-btn-sm" onClick={addRelation}>+ relation</button>
            </div>
          </div>
          {relations.length === 0 && <p className="mge-seq-empty">{t.classDiagram.relationsEmpty}</p>}
          {relations.map((rel, idx) => (
            <div key={idx} className="mge-seq-row">
              <input
                className="mge-seq-input"
                list={`mge-cls-classes-${idx}`}
                value={rel.from}
                onChange={(e) => updateRelation(idx, { from: e.target.value })}
                placeholder="From"
              />
              <datalist id={`mge-cls-classes-${idx}`}>
                {classNames.map((n) => <option key={n} value={n} />)}
              </datalist>
              <select
                className="mge-seq-select"
                value={rel.relation}
                onChange={(e) => updateRelation(idx, { relation: e.target.value })}
              >
                {RELATION_TYPES.map(({ sym, label }) => (
                  <option key={sym} value={sym}>{label}</option>
                ))}
              </select>
              <input
                className="mge-seq-input"
                list={`mge-cls-classes-to-${idx}`}
                value={rel.to}
                onChange={(e) => updateRelation(idx, { to: e.target.value })}
                placeholder="To"
              />
              <datalist id={`mge-cls-classes-to-${idx}`}>
                {classNames.map((n) => <option key={n} value={n} />)}
              </datalist>
              <span className="mge-seq-row-label">:</span>
              <input
                className="mge-seq-input mge-seq-input-wide"
                value={rel.label ?? ""}
                onChange={(e) => updateRelation(idx, { label: e.target.value || undefined })}
                placeholder="label (optional)"
              />
              <button className="mge-seq-btn mge-seq-btn-sm mge-seq-btn-danger" onClick={() => deleteRelation(idx)}>×</button>
            </div>
          ))}
        </section>

        {/* ── Notes ── */}
        <section className="mge-seq-section">
          <div className="mge-seq-section-header">
            <span className="mge-seq-section-title">Notes</span>
            <div className="mge-seq-add-btns">
              <button className="mge-seq-btn mge-seq-btn-sm" onClick={addNote}>+ note</button>
            </div>
          </div>
          {notes.length === 0 && <p className="mge-seq-empty">{t.common.notesEmpty}</p>}
          {notes.map((note, idx) => (
            <div key={idx} className="mge-seq-row">
              <span className="mge-seq-badge">note</span>
              <span className="mge-seq-row-label">for</span>
              <input
                className="mge-seq-input"
                list={`mge-cls-note-cls-${idx}`}
                value={note.forClass ?? ""}
                onChange={(e) => updateNote(idx, { forClass: e.target.value || undefined })}
                placeholder="ClassName (optional)"
              />
              <datalist id={`mge-cls-note-cls-${idx}`}>
                {classNames.map((n) => <option key={n} value={n} />)}
              </datalist>
              <span className="mge-seq-row-label">:</span>
              <input
                className="mge-seq-input mge-seq-input-wide"
                value={note.text}
                onChange={(e) => updateNote(idx, { text: e.target.value })}
                placeholder="note text"
              />
              <button className="mge-seq-btn mge-seq-btn-sm mge-seq-btn-danger" onClick={() => deleteNote(idx)}>×</button>
            </div>
          ))}
        </section>

        {/* ── Raw lines (read-only) ── */}
        {rawItems.length > 0 && (
          <section className="mge-seq-section">
            <div className="mge-seq-section-header">
              <span className="mge-seq-section-title">{t.common.unparsedLines}</span>
            </div>
            {rawItems.map((r, idx) => (
              <div key={idx} className="mge-seq-row mge-seq-row-raw">
                <span className="mge-seq-badge mge-seq-badge-raw">raw</span>
                <code className="mge-seq-raw-line">{r.line.trim()}</code>
              </div>
            ))}
          </section>
        )}
      </div>
    </EditorShell>
  );
};
