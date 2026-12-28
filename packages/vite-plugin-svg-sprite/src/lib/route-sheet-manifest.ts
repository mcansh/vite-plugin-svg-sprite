export type RouteSheetManifest = {
  moduleUrls: Readonly<Record<string, string>>
}

function iconReach(
  imports: ReadonlyMap<string, readonly string[]>,
  iconsByModule: ReadonlyMap<string, readonly string[]>,
) {
  let reach = new Map<string, boolean>()

  function reaches(moduleId: string): boolean {
    let cached = reach.get(moduleId)

    if (cached !== undefined) return cached

    reach.set(moduleId, false)

    let found = iconsByModule.has(moduleId)

    if (!found) {
      for (let child of imports.get(moduleId) ?? []) {
        if (!reaches(child)) continue

        found = true
        break
      }
    }

    reach.set(moduleId, found)

    return found
  }

  return reaches
}

function isIconBranch(
  moduleId: string,
  imports: ReadonlyMap<string, readonly string[]>,
  reaches: (moduleId: string) => boolean,
) {
  let count = 0

  for (let child of imports.get(moduleId) ?? []) {
    if (!reaches(child)) continue

    count += 1

    if (count >= 2) return true
  }

  return false
}

function branchScope(
  moduleId: string,
  root: string,
  parents: ReadonlyMap<string, readonly string[]>,
  imports: ReadonlyMap<string, readonly string[]>,
  reaches: (moduleId: string) => boolean,
) {
  let current = moduleId
  let seen = new Set<string>()

  while (!seen.has(current)) {
    seen.add(current)
    let owners = parents.get(current) ?? []

    if (owners.length !== 1) return current

    let parent = owners[0]

    if (!parent || splitsBelowRoot(parent, root, parents, imports, reaches)) return current

    current = parent
  }

  return current
}

function splitsBelowRoot(
  moduleId: string,
  root: string,
  parents: ReadonlyMap<string, readonly string[]>,
  imports: ReadonlyMap<string, readonly string[]>,
  reaches: (moduleId: string) => boolean,
) {
  if (!isIconBranch(moduleId, imports, reaches)) return false

  let stack = [...(parents.get(moduleId) ?? [])]
  let seen = new Set<string>()

  while (stack.length > 0) {
    let current = stack.pop()

    if (current === undefined || seen.has(current)) continue

    seen.add(current)

    if (current !== root && isIconBranch(current, imports, reaches)) return false

    stack.push(...(parents.get(current) ?? []))
  }

  return true
}

export function sheetsFromGraph(
  imports: ReadonlyMap<string, readonly string[]>,
  iconsByModule: ReadonlyMap<string, readonly string[]>,
  dynamicRoots: ReadonlySet<string> = new Set(),
) {
  let parents = new Map<string, string[]>()

  for (let [moduleId, children] of imports) {
    let known = parents.get(moduleId)

    if (!known) parents.set(moduleId, [])

    for (let child of children) {
      let owners = parents.get(child)

      if (!owners) {
        owners = []
        parents.set(child, owners)
      }

      owners.push(moduleId)
    }
  }

  let scopeByModule = new Map<string, string>()
  let modules = new Set<string>([...imports.keys(), ...parents.keys(), ...iconsByModule.keys()])
  let reachesIcon = iconReach(imports, iconsByModule)
  let ownedByRoot = new Map<string, Set<string>>()

  for (let moduleId of modules) {
    let roots: string[] = []
    let seen = new Set<string>()
    let stack = [moduleId]

    while (stack.length > 0) {
      let current = stack.pop()

      if (current === undefined || seen.has(current)) continue
      seen.add(current)
      let owners = parents.get(current) ?? []

      if (owners.length === 0) {
        if (reachesIcon(current)) roots.push(current)
      } else {
        stack.push(...owners)
      }
    }

    if (roots.length !== 1) {
      scopeByModule.set(moduleId, moduleId)
      continue
    }

    let root = roots[0] ?? moduleId
    let owned = ownedByRoot.get(root)

    if (!owned) {
      owned = new Set()
      ownedByRoot.set(root, owned)
    }

    owned.add(moduleId)
  }

  for (let [root, owned] of ownedByRoot) {
    let exclusiveImports = new Map<string, string[]>()
    let exclusiveParents = new Map<string, string[]>()
    let exclusiveIcons = new Map<string, readonly string[]>()

    for (let moduleId of owned) {
      let children = (imports.get(moduleId) ?? []).filter((child) => owned.has(child))

      exclusiveImports.set(moduleId, children)

      let icons = iconsByModule.get(moduleId)

      if (icons) exclusiveIcons.set(moduleId, icons)

      for (let child of children) {
        let owners = exclusiveParents.get(child)

        if (!owners) {
          owners = []
          exclusiveParents.set(child, owners)
        }

        owners.push(moduleId)
      }
    }

    let reaches = iconReach(exclusiveImports, exclusiveIcons)

    for (let moduleId of owned) {
      scopeByModule.set(
        moduleId,
        dynamicRoots.has(root)
          ? root
          : branchScope(moduleId, root, exclusiveParents, exclusiveImports, reaches),
      )
    }
  }

  let iconsByScope = new Map<string, string[]>()

  for (let [moduleId, icons] of iconsByModule) {
    let scope = scopeByModule.get(moduleId) ?? moduleId
    let list = iconsByScope.get(scope)

    if (!list) {
      list = []
      iconsByScope.set(scope, list)
    }

    for (let icon of icons) {
      if (!list.includes(icon)) list.push(icon)
    }
  }

  for (let list of iconsByScope.values()) list.sort()

  return { scopeByModule, iconsByScope }
}

function normalizeRouteId(value: string) {
  if (value.startsWith("file://")) {
    let url = new URL(value)

    value =
      decodeURIComponent(url.pathname).replace(/^\/(?=[A-Za-z]:\/)/, "") + url.search + url.hash
  }

  return value.replaceAll("\\", "/").replace(/^\.\//, "")
}

function matchModule(manifest: RouteSheetManifest, id: string) {
  let urls = manifest.moduleUrls

  if (Object.hasOwn(urls, id)) return id

  if (!/^(?:[A-Za-z]:)?\//.test(id)) return

  let end = id.search(/[?#]/)
  let pathname = end === -1 ? id : id.slice(0, end)
  let match: string | undefined

  for (let slash = pathname.indexOf("/"); slash !== -1; slash = pathname.indexOf("/", slash + 1)) {
    let suffix = id.slice(slash + 1)

    if (!Object.hasOwn(urls, suffix)) continue

    if (match !== undefined) return
    match = suffix
  }

  return match
}

export function routeSpriteUrlForManifest(
  manifest: RouteSheetManifest,
  moduleIds: readonly string[],
) {
  let urls: string[] = []

  for (let requested of moduleIds) {
    let key = matchModule(manifest, normalizeRouteId(requested))

    if (key === undefined) continue
    let url = manifest.moduleUrls[key]

    if (url) urls.push(url)
  }

  let first = urls[0]

  if (first === undefined) return ""

  return urls.every((url) => url === first) ? first : ""
}
