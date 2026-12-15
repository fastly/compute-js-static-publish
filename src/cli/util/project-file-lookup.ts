/*
 * Copyright Fastly, Inc.
 * Licensed under the MIT license. See LICENSE file for details.
 */

import fs from 'node:fs';
import path from 'node:path';

import { PROJECT_FILE_NAME, PROJECT_FILE_NAMES } from '../../models/config/static-publish-project.js';

// A dir has at most one project file.
export class ProjectFileConflictError extends Error {
  names: string[];

  constructor(names: string[]) {
    super(`This directory has more than one project file: ${names.join(', ')}. Keep only one of them.`);
    this.names = names;
  }
}

// The names of the project files in dir, in the order of PROJECT_FILE_NAMES.
export function findProjectFileNames(dir: string = '.'): string[] {
  return PROJECT_FILE_NAMES.filter(name => fs.existsSync(path.resolve(dir, name)));
}

// The name of the project file in dir, or null if there is none. Throws
// ProjectFileConflictError if there is more than one.
export function findProjectFile(dir: string = '.'): string | null {
  const names = findProjectFileNames(dir);
  if (names.length > 1) {
    throw new ProjectFileConflictError(names);
  }
  return names[0] ?? null;
}

// The name of the project file for a message: the file in dir, or the default
// name if dir has no project file (or more than one).
export function projectFileName(dir: string = '.'): string {
  const names = findProjectFileNames(dir);
  return names.length === 1 ? names[0] : PROJECT_FILE_NAME;
}

// The name of the project file for a message that tells the customer to make
// or find one.
export const PROJECT_FILE_NAME_HINT = `${PROJECT_FILE_NAME} (or .mjs or .cjs)`;

// The `type` of the nearest package.json, from dir upward. Undefined if there
// is no package.json, it cannot be read, or it has no `type`.
export function nearestPackageType(dir: string = '.'): string | undefined {
  for (let current = path.resolve(dir); ; current = path.dirname(current)) {
    const candidate = path.join(current, 'package.json');
    if (fs.existsSync(candidate)) {
      try {
        const type = JSON.parse(fs.readFileSync(candidate, 'utf-8'))?.type;
        return typeof type === 'string' ? type : undefined;
      } catch {
        return undefined;
      }
    }
    if (path.dirname(current) === current) {
      return undefined;
    }
  }
}

// The name of the project file that scaffold --managed writes in dir: .mjs if
// the nearest package.json has "type": "commonjs" (the file uses export
// default), else .js.
export function newProjectFileName(dir: string = '.'): string {
  return nearestPackageType(dir) === 'commonjs' ? 'static-publish.project.mjs' : PROJECT_FILE_NAME;
}
