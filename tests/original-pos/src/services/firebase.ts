// Test-only fail-closed dependency boundary; original engine tests never need a live DB.
// This file is deliberately not the production source Firebase bootstrap.
export const db: any = null;
