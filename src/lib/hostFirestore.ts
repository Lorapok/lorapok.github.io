/* eslint-disable @typescript-eslint/no-explicit-any -- This module stands in for Firestore document data, which is an open record. */
type OfficeFields = { [key: string]: any };
type OfficeDoc = { id: string; data: () => OfficeFields };
type OfficeSnap = {
  docs: OfficeDoc[];
  empty: boolean;
  exists?: () => boolean;
  data?: () => OfficeFields | undefined;
  metadata?: { fromCache: boolean };
};
type Constraint = { kind: string; field?: string; op?: string; value?: unknown };
type Ref = { kind: "doc" | "col" | "query"; path: string; id?: string; constraints?: Constraint[] };

export function serverTimestamp() {
  return { __op: "serverTimestamp" };
}

export function arrayUnion(...values: unknown[]) {
  return { __op: "arrayUnion", values };
}

let backend: "unknown" | "host" | "firebase" = "unknown";

export async function officeBackend(): Promise<"host" | "firebase"> {
  if (backend !== "unknown") return backend;
  try {
    const response = await fetch("/api/auth/session", { credentials: "include" });
    backend = response.ok ? "host" : "firebase";
  } catch {
    backend = "firebase";
  }
  return backend;
}

export function collection(_db: unknown, path: string) {
  return { kind: "col", path } satisfies Ref;
}

export function doc(_db: unknown, path: string, id?: string): Ref {
  if (id === undefined) return { kind: "doc", path };
  return { kind: "doc", path: `${path}/${id}`, id };
}

export function where(field: string, op: string, value: unknown): Constraint {
  return { kind: "where", field, op, value };
}
export function orderBy(field: string, direction: "asc" | "desc" = "asc"): Constraint {
  return { kind: "orderBy", field, value: direction };
}
export function limit(count: number): Constraint {
  return { kind: "limit", value: count };
}
export function limitToLast(count: number): Constraint {
  return { kind: "limitToLast", value: count };
}
export function or(...items: Constraint[]): Constraint {
  void items;
  return { kind: "or" };
}
export function query(ref: Ref, ...constraints: Constraint[]): Ref {
  return { kind: "query", path: ref.path, constraints };
}

function apiCollection(path: string) {
  const nested = path.match(/^chat_rooms\/([^/]+)\/messages$/);
  const name = nested ? `chat_messages:${nested[1]}` : path;
  return encodeURIComponent(name.replaceAll("/", "~"));
}

function reviveValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reviveValue);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const date = new Date(value);
    return { toDate: () => date, seconds: Math.floor(date.getTime() / 1000) };
  }
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  if (typeof record.seconds === "number") {
    const date = new Date(Number(record.seconds) * 1000);
    return { ...record, toDate: () => date };
  }
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, reviveValue(item)]));
}

function reviveRecord(item: Record<string, unknown> & { id: string }) {
  return reviveValue(item) as Record<string, unknown> & { id: string };
}

function splitRef(reference: Ref) {
  if (reference.id) {
    const suffix = `/${reference.id}`;
    const collectionPath = reference.path.endsWith(suffix) ? reference.path.slice(0, -suffix.length) : reference.path;
    return { collectionPath, id: reference.id };
  }
  const parts = reference.path.split("/");
  const id = parts.pop() || crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return { collectionPath: parts.join("/"), id };
}

async function readItems(path: string) {
  const response = await fetch(`/api/office/${apiCollection(path)}`, { credentials: "include" });
  if (!response.ok) throw new Error(`Office request failed (${response.status})`);
  const data = await response.json();
  return (data.items || []) as Array<Record<string, unknown> & { id: string }>;
}

function applyConstraints(items: Array<Record<string, unknown> & { id: string }>, constraints: Constraint[] = []) {
  let next = [...items];
  for (const constraint of constraints) {
    if (constraint.kind === "where" && constraint.op === "==") {
      next = next.filter((item) => item[constraint.field || ""] === constraint.value);
    }
    if (constraint.kind === "where" && constraint.op === "array-contains") {
      next = next.filter((item) => Array.isArray(item[constraint.field || ""]) && (item[constraint.field || ""] as unknown[]).includes(constraint.value));
    }
    if (constraint.kind === "orderBy") {
      const field = constraint.field || "";
      const direction = constraint.value === "desc" ? -1 : 1;
      next.sort((left, right) => (left[field] > right[field] ? direction : left[field] < right[field] ? -direction : 0));
    }
    if (constraint.kind === "limit") next = next.slice(0, Number(constraint.value));
    if (constraint.kind === "limitToLast") next = next.slice(-Number(constraint.value));
  }
  return next;
}

function toSnap(items: Array<Record<string, unknown> & { id: string }>): OfficeSnap {
  return {
    docs: items.map((item) => ({ id: String(item.id), data: () => item })),
    empty: items.length === 0,
    metadata: { fromCache: false },
  };
}

async function firebaseHandle() {
  const [{ db }, firestore] = await Promise.all([import("./firebase"), import("firebase/firestore")]);
  return { db, firestore };
}

type FirebaseApi = {
  doc: (...args: any[]) => any;
  collection: (...args: any[]) => any;
  query: (...args: any[]) => any;
  where: (...args: any[]) => any;
  orderBy: (...args: any[]) => any;
  limit: (...args: any[]) => any;
  limitToLast: (...args: any[]) => any;
  onSnapshot: (...args: any[]) => () => void;
  setDoc: (...args: any[]) => Promise<unknown>;
  addDoc: (...args: any[]) => Promise<unknown>;
  getDoc: (...args: any[]) => Promise<unknown>;
  getDocs: (...args: any[]) => Promise<unknown>;
  deleteDoc: (...args: any[]) => Promise<unknown>;
  serverTimestamp: () => unknown;
  arrayUnion: (...values: unknown[]) => unknown;
  Timestamp: { fromDate: (date: Date) => unknown };
};

export class Timestamp {
  seconds: number;
  nanoseconds: number;
  constructor(seconds: number, nanoseconds = 0) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }
  static now() {
    return Timestamp.fromDate(new Date());
  }
  static fromDate(date: Date) {
    return new Timestamp(Math.floor(date.getTime() / 1000), (date.getTime() % 1000) * 1e6);
  }
  toDate() {
    return new Date(this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6));
  }
  toJSON() {
    return { seconds: this.seconds, nanoseconds: this.nanoseconds };
  }
}

async function firebaseValue(value: unknown, firestore: FirebaseApi): Promise<unknown> {
  if (value instanceof Timestamp) return firestore.Timestamp.fromDate(value.toDate());
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as { __op?: string; values?: unknown[] };
  if (record.__op === "serverTimestamp") return firestore.serverTimestamp();
  if (record.__op === "arrayUnion") return firestore.arrayUnion(...(record.values || []));
  return value;
}

async function firebaseData(data: OfficeFields, firestore: FirebaseApi) {
  const entries = await Promise.all(Object.entries(data).map(async ([key, value]) => [key, await firebaseValue(value, firestore)]));
  return Object.fromEntries(entries);
}

function firebaseTarget(firestore: FirebaseApi, db: unknown, target: Ref) {
  if (target.kind === "doc") {
    const { collectionPath, id } = splitRef(target);
    return firestore.doc(db, collectionPath, id);
  }
  const base = firestore.collection(db, target.path);
  const constraints = (target.constraints || []).flatMap((constraint) => {
    if (constraint.kind === "where") return [firestore.where(constraint.field, constraint.op, constraint.value)];
    if (constraint.kind === "orderBy") return [firestore.orderBy(constraint.field, constraint.value)];
    if (constraint.kind === "limit") return [firestore.limit(constraint.value)];
    if (constraint.kind === "limitToLast") return [firestore.limitToLast(constraint.value)];
    return [];
  });
  return constraints.length ? firestore.query(base, ...constraints) : base;
}

export function onSnapshot(
  target: Ref,
  onNextOrOptions: ((snap: OfficeSnap) => void) | Record<string, unknown>,
  onNextOrError?: ((snap: OfficeSnap) => void) | ((error: Error) => void),
  maybeError?: (error: Error) => void,
) {
  const onNext = typeof onNextOrOptions === "function" ? onNextOrOptions : onNextOrError as (snap: OfficeSnap) => void;
  const onError = typeof onNextOrOptions === "function" ? onNextOrError as ((error: Error) => void) | undefined : maybeError;
  let stopped = false;
  let timer = 0;
  let unsubscribeFirebase = () => undefined;
  const tick = async () => {
    if (stopped) return;
    try {
      if (await officeBackend() === "firebase") {
        const { db, firestore } = await firebaseHandle();
        const api = firestore as FirebaseApi;
        const reference = firebaseTarget(api, db, target);
        unsubscribeFirebase = api.onSnapshot(reference, onNext, onError);
        return;
      }
      if (target.kind === "doc") {
        const { collectionPath, id } = splitRef(target);
        const response = await fetch(`/api/office/${apiCollection(collectionPath)}/${encodeURIComponent(id)}`, { credentials: "include" });
        if (response.status === 404) {
          onNext({ docs: [], empty: true, exists: () => false, data: () => undefined, metadata: { fromCache: false } });
        } else if (!response.ok) {
          throw new Error(`Office request failed (${response.status})`);
        } else {
          const body = await response.json();
          const item = body.item ? reviveRecord(body.item as Record<string, unknown> & { id: string }) : undefined;
          onNext({
            docs: item ? [{ id: String(item.id), data: () => item }] : [],
            empty: !item,
            exists: () => Boolean(item),
            data: () => item,
            metadata: { fromCache: false },
          });
        }
      } else {
        const items = applyConstraints((await readItems(target.path)).map(reviveRecord), target.constraints);
        onNext(toSnap(items));
      }
    } catch (error) {
      onError?.(error instanceof Error ? error : new Error("Office sync failed"));
    }
    if (!stopped) timer = window.setTimeout(tick, 4000);
  };
  void tick();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    unsubscribeFirebase();
  };
}

async function writeRecord(collectionPath: string, id: string, payload: Record<string, unknown>) {
  const response = await fetch(`/api/office/${apiCollection(collectionPath)}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Office save failed (${response.status})`);
}

export async function setDoc(reference: Ref, data: OfficeFields, options?: { merge?: boolean }) {
  if (await officeBackend() === "firebase") {
    const { db, firestore } = await firebaseHandle();
    const api = firestore as FirebaseApi;
    const { collectionPath, id } = splitRef(reference);
    return api.setDoc(api.doc(db, collectionPath, id), await firebaseData(data, api), options);
  }
  const { collectionPath, id } = splitRef(reference);
  await writeRecord(collectionPath, id, data);
}

export async function updateDoc(reference: Ref, data: OfficeFields) {
  await setDoc(reference, data, { merge: true });
}

export async function addDoc(reference: Ref, data: OfficeFields) {
  if (await officeBackend() === "firebase") {
    const { db, firestore } = await firebaseHandle();
    const api = firestore as FirebaseApi;
    return api.addDoc(api.collection(db, reference.path), await firebaseData(data, api));
  }
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  await writeRecord(reference.path, id, { ...data, id });
  return { id };
}

export async function deleteDoc(reference: Ref) {
  if (await officeBackend() === "firebase") {
    const { db, firestore } = await firebaseHandle();
    const api = firestore as FirebaseApi;
    const { collectionPath, id } = splitRef(reference);
    return api.deleteDoc(api.doc(db, collectionPath, id));
  }
  const { collectionPath, id } = splitRef(reference);
  const response = await fetch(`/api/office/${apiCollection(collectionPath)}/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!response.ok) throw new Error(`Office delete failed (${response.status})`);
}

export async function getDoc(reference: Ref): Promise<{ exists: () => boolean; data: () => OfficeFields | undefined; id?: string }> {
  if (await officeBackend() === "firebase") {
    const { db, firestore } = await firebaseHandle();
    const api = firestore as FirebaseApi;
    return api.getDoc(api.doc(db, reference.path)) as Promise<{ exists: () => boolean; data: () => OfficeFields | undefined; id?: string }>;
  }
  const { collectionPath, id } = splitRef(reference);
  const response = await fetch(`/api/office/${apiCollection(collectionPath)}/${encodeURIComponent(id)}`, { credentials: "include" });
  if (response.status === 404) return { exists: () => false, data: () => undefined, id };
  if (!response.ok) throw new Error(`Office read failed (${response.status})`);
  const body = await response.json();
  const item = body.item ? reviveRecord(body.item as Record<string, unknown> & { id: string }) : undefined;
  return { exists: () => Boolean(item), data: () => item, id: item?.id || id };
}

export async function getDocs(target: Ref): Promise<OfficeSnap> {
  if (await officeBackend() === "firebase") {
    const { db, firestore } = await firebaseHandle();
    const api = firestore as FirebaseApi;
    return api.getDocs(firebaseTarget(api, db, target)) as Promise<OfficeSnap>;
  }
  const items = applyConstraints((await readItems(target.path)).map(reviveRecord), target.constraints);
  return toSnap(items);
}

export function writeBatch(db: unknown) {
  void db;
  const operations: Array<() => Promise<unknown>> = [];
  return {
    set(reference: Ref, data: OfficeFields, options?: { merge?: boolean }) {
      operations.push(() => setDoc(reference, data, options));
    },
    delete(reference: Ref) {
      operations.push(() => deleteDoc(reference));
    },
    async commit() {
      for (const operation of operations) await operation();
    },
  };
}

export const getDocFromServer = getDoc;
