import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
}

let _app: FirebaseApp | undefined;
let _db: Firestore | undefined;
let _connectionTested = false;

export function getFirebaseApp(): FirebaseApp {
  if (!_app) {
    _app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  }
  return _app;
}

export function getFirebaseDb(): Firestore {
  if (!_db) {
    const app = getFirebaseApp();
    if (typeof window !== "undefined") {
      try {
        _db = initializeFirestore(
          app,
          {
            localCache: persistentLocalCache({
              tabManager: persistentMultipleTabManager(),
            }),
          },
          firebaseConfig.firestoreDatabaseId,
        );
      } catch {
        _db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
      }
    } else {
      _db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
  return _db;
}

export async function testFirestoreConnection(): Promise<void> {
  if (typeof window === "undefined" || _connectionTested) return;
  _connectionTested = true;
  try {
    await getDocFromServer(doc(getFirebaseDb(), "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration (client is offline).");
    }
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export { firebaseConfig };
