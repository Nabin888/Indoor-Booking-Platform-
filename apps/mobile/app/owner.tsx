import React from 'react';
import { OwnerWorkspace } from '../src/components/OwnerWorkspace';
import { DEMO } from '../src/lib/gateway';
import { OwnerPos } from '../src/owner/OwnerPos';
// The demo build keeps the offline workspace; the live app runs the same owner POS as the web portal.
export default function Owner() {
  return DEMO ? <OwnerWorkspace /> : <OwnerPos />;
}
