import { colorPattern, isPlainObject, isValidExtensionId, normalizeSemver } from './util.ts';

const COMPILED_COLOR1 = /\bcolor1\s*:\s*['"](#[0-9a-fA-F]{6})['"]/;

// Kept in step with ../extend/src/metadata.ts and the marketplace UI's filter
// list. A test in each repo pins the values.
export const CATEGORIES = [
  'blocks',
  'ui',
  'input',
  'audio',
  'graphics',
  'data',
  'network',
  'utility',
  'game',
  'other',
];
export const TARGETS = ['turbowarp', 'penguinmod', 'mistwarp'];
const TAG_PATTERN = /^[a-z0-9-]{1,24}$/;
const MAX_TAGS = 8;
const MAX_CHANGELOG = 4000;

// Derive the publish manifest from extend.yaml. The registry no longer accepts
// pre-compiled code: the manifest is whatever the project declares so a review
// of the source is a review of the artifact.
// Extend always emits color1 in getInfo(), using the product primary when the
// project did not declare one. The manifest carries a declared color, but the
// compiled artifact is where the value actually served to editors lives, so
// read it when the declaration is absent (or a build hook replaced the field).
export function color1FromCompiledCode(code) {
  if (!code) return null;
  const text = typeof code === 'string' ? code : code.toString('utf8');
  const match = COMPILED_COLOR1.exec(text);
  return match ? match[1] : null;
}

export function manifestFromProject(projectConfig, pathId) {
  const errors: any[] = [];
  const ext =
    isPlainObject(projectConfig.extension) && typeof projectConfig.extension === 'object'
      ? projectConfig.extension
      : {};

  if (!isValidExtensionId(ext.id) || ext.id !== pathId) {
    errors.push({
      field: 'extension.id',
      message: `Must equal the id in the path ("${pathId}").`,
    });
  }
  if (!normalizeSemver(projectConfig.version)) {
    errors.push({ field: 'version', message: 'Must be a valid SemVer string.' });
  }
  if (
    projectConfig.license !== undefined &&
    (typeof projectConfig.license !== 'string' || projectConfig.license.length === 0)
  ) {
    errors.push({
      field: 'license',
      message: 'License (SPDX identifier) is required when provided.',
    });
  }
  if (projectConfig.description !== undefined && typeof projectConfig.description !== 'string') {
    errors.push({ field: 'description', message: 'Must be a string when provided.' });
  }
  if (
    projectConfig.name !== undefined &&
    (typeof projectConfig.name !== 'string' || projectConfig.name.length === 0)
  ) {
    errors.push({
      field: 'name',
      message: 'Must be a non-empty string when provided.',
    });
  }
  if (projectConfig.author !== undefined && typeof projectConfig.author !== 'string') {
    errors.push({ field: 'author', message: 'Must be a string when provided.' });
  }
  if (ext.isUnsandboxed !== undefined && typeof ext.isUnsandboxed !== 'boolean') {
    errors.push({
      field: 'extension.isUnsandboxed',
      message: 'Must be a boolean when provided.',
    });
  }
  for (const color of ['color1', 'color2', 'color3']) {
    if (
      ext[color] !== undefined &&
      (typeof ext[color] !== 'string' || !colorPattern.test(ext[color]))
    ) {
      errors.push({
        field: `extension.${color}`,
        message: 'Must be "#RRGGBB" when provided.',
      });
    }
  }
  if (
    projectConfig.category !== undefined &&
    (typeof projectConfig.category !== 'string' || !CATEGORIES.includes(projectConfig.category))
  ) {
    errors.push({
      field: 'category',
      message: `Must be one of: ${CATEGORIES.join(', ')}.`,
    });
  }
  if (projectConfig.tags !== undefined) {
    if (!Array.isArray(projectConfig.tags) || projectConfig.tags.length > MAX_TAGS) {
      errors.push({ field: 'tags', message: `Must be at most ${MAX_TAGS} tags.` });
    } else {
      const seen = new Set();
      for (const tag of projectConfig.tags) {
        if (typeof tag !== 'string' || !TAG_PATTERN.test(tag)) {
          errors.push({
            field: 'tags',
            message: 'Tags must be 1-24 lower-case letters, digits, or hyphens.',
          });
          break;
        }
        if (seen.has(tag)) {
          errors.push({ field: 'tags', message: `Repeats "${tag}".` });
          break;
        }
        seen.add(tag);
      }
    }
  }
  if (projectConfig.targets !== undefined) {
    if (
      !Array.isArray(projectConfig.targets) ||
      projectConfig.targets.length === 0 ||
      projectConfig.targets.length > TARGETS.length
    ) {
      errors.push({
        field: 'targets',
        message: `Must list 1 to ${TARGETS.length} editors.`,
      });
    } else {
      const seen = new Set();
      for (const target of projectConfig.targets) {
        if (typeof target !== 'string' || !TARGETS.includes(target)) {
          errors.push({
            field: 'targets',
            message: `Editors must be one of: ${TARGETS.join(', ')}.`,
          });
          break;
        }
        if (seen.has(target)) {
          errors.push({ field: 'targets', message: `Repeats "${target}".` });
          break;
        }
        seen.add(target);
      }
    }
  }
  if (projectConfig.publicSource !== undefined && typeof projectConfig.publicSource !== 'boolean') {
    errors.push({ field: 'publicSource', message: 'Must be a boolean when provided.' });
  }
  if (projectConfig.changelog !== undefined) {
    if (typeof projectConfig.changelog !== 'string') {
      errors.push({ field: 'changelog', message: 'Must be a string when provided.' });
    } else if (projectConfig.changelog.length > MAX_CHANGELOG) {
      errors.push({ field: 'changelog', message: `Must be at most ${MAX_CHANGELOG} characters.` });
    }
  }
  if (errors.length > 0) return { errors, manifest: null };

  const extName = ext.name;
  const name =
    typeof projectConfig.name === 'string' && projectConfig.name.length > 0
      ? projectConfig.name
      : typeof extName === 'string' && extName.length > 0
        ? extName
        : pathId;
  return {
    errors: [],
    // String() keeps every stored field a verified string even if a future
    // edit relaxes a check above; the database columns are TEXT.
    manifest: {
      version: normalizeSemver(projectConfig.version),
      name: String(name),
      license: String(typeof projectConfig.license === 'string' ? projectConfig.license : 'MIT'),
      description: String(
        typeof projectConfig.description === 'string' ? projectConfig.description : '',
      ),
      author: typeof projectConfig.author === 'string' ? projectConfig.author : null,
      // Tri-state on purpose: Boolean() would turn the string "false" into
      // true, and collapsing an explicit false into null would lose the
      // difference between "declares itself sandboxed" and "says nothing".
      isUnsandboxed: typeof ext.isUnsandboxed === 'boolean' ? ext.isUnsandboxed : null,
      color1: typeof ext.color1 === 'string' ? ext.color1 : null,
      color2: typeof ext.color2 === 'string' ? ext.color2 : null,
      color3: typeof ext.color3 === 'string' ? ext.color3 : null,
      category: typeof projectConfig.category === 'string' ? projectConfig.category : null,
      tags: Array.isArray(projectConfig.tags) ? projectConfig.tags.slice() : [],
      targets: Array.isArray(projectConfig.targets) ? projectConfig.targets.slice() : [],
      changelog: typeof projectConfig.changelog === 'string' ? projectConfig.changelog : '',
      publicSource: projectConfig.publicSource === true,
    },
  };
}
