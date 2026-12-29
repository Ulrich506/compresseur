/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useContext } from 'react';
import { ArchiveContext, ArchiveContextValue } from '../state/ArchiveContext';

export function useArchive(): ArchiveContextValue {
  const ctx = useContext(ArchiveContext);
  if (!ctx) {
    throw new Error('useArchive doit être utilisé à l’intérieur de ArchiveProvider');
  }
  return ctx;
}
