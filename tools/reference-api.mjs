// Reads the controllers with the TypeScript compiler and describes every route as OpenAPI 3.1. Nothing
// is written by hand next to a route: the request comes from the contract that checks it, wherever in
// the domain that happens, and the answer comes from the type that the handler returns.
import { createRequire } from 'node:module'
import { globSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import ts from 'typescript'

const root = resolve(import.meta.dirname, '..')
const verbs = { Get: 'get', Post: 'post', Put: 'put', Patch: 'patch', Delete: 'delete' }
const areas = {
  AuthController: 'Sign-in and security',
  OidcController: 'Sign-in and security',
  AppController: 'Phone app',
  FamilyController: 'Family sign-in',
  CRMController: 'CRM',
  IntegrationsController: 'Connectors and webhooks',
  AdmissionsController: 'Leads and admissions',
  LeadImportController: 'Leads and admissions',
  CaptureController: 'Lead capture',
  OnlineAdmissionsController: 'Online applications',
  OnboardingController: 'Admission cases',
  SchoolController: 'School and students',
  PhotosController: 'School and students',
  FinanceController: 'Fees and accounting',
  PaymentsController: 'Online payments',
  SchoolDayController: 'Timetable and attendance',
  ExamsController: 'Exams',
  StaffController: 'Staff and payroll',
  PayrollAccountsController: 'Staff and payroll',
  SuppliesController: 'Purchasing, stock and assets',
  ShopController: 'Uniforms and books',
  ServicesController: 'Transport, hostel and notices',
  BusesController: 'Live buses',
  PortalController: 'Family portal',
  LearningController: 'Learning',
  OnlineLearningController: 'Learning',
  LearningFilesController: 'Learning files',
  LibraryController: 'Library',
  NotificationsController: 'Alerts and messages',
  AiController: 'AI',
  PlatformController: 'Owner portal',
  DeploymentsController: 'Deployments',
  AgentsController: 'Deployments',
}
const words = (name) =>
  name
    .replace(/Controller$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]/g, ' ')
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1)
const acronyms = /\b(ai|crm|erp|hr|lms|sms|csv|pdf|id)\b/gi
// saveAiSettings becomes "Save AI settings".
const title = (name) =>
  sentence(words(name).toLowerCase()).replace(acronyms, (part) => part.toUpperCase())
// Sign-in routes work in several steps, so no single function names them. Their address does.
const byAddress = /^(Auth|Oidc|App|Family)Controller$/
const names = {
  'POST /crm': 'Change a CRM record',
  'POST /enquiries': 'Add a lead',
  'PATCH /enquiries/:id': 'Change a lead',
  'GET /enquiries/:id/activity': 'History of a lead',
  'POST /erp/receipts': 'Record a payment at the office',
  'POST /erp/bills/:id/payments': 'Record a payment on one bill',
}
// Steps that many routes share. They say nothing about what one route is for.
const helpers =
  /^(identityMode|staffOnly|demoSelector|sealText|openText|equal|audit|requireAccess|writable|localSchools|schoolExists|gatewayNamed|phonesReached|admit|issueCode|consumeCode|tryAccount|verify\w+)$/

function program() {
  const files = globSync('apps/api/src/*.ts', { cwd: root }).map((file) => join(root, file))
  // Straight to the sources, because the built declarations leave out what a function does.
  const paths = {
    '@campus/monitoring/metrics': [join(root, 'packages/monitoring/src/metrics.ts')],
    '@campus/*': [join(root, 'packages/*/src/index.ts')],
  }
  return ts.createProgram(files, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.Node16,
    moduleResolution: ts.ModuleResolutionKind.Node16,
    strict: true,
    esModuleInterop: true,
    skipLibCheck: true,
    experimentalDecorators: true,
    noEmit: true,
    paths,
  })
}

const text = (node) => (node && ts.isStringLiteralLike(node) ? node.text : undefined)
function decorators(node) {
  return (ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).flatMap((d) =>
    ts.isCallExpression(d.expression)
      ? [{ name: d.expression.expression.getText(), args: d.expression.arguments }]
      : [],
  )
}
function commentAbove(node) {
  const source = node.getSourceFile().text
  const ranges = ts.getLeadingCommentRanges(source, node.getFullStart()) ?? []
  const lines = ranges.map((r) =>
    source
      .slice(r.pos, r.end)
      .replace(/^\/\*+|\*+\/$|^\/\/ ?/g, '')
      .replace(/^\s*\* ?/gm, '')
      .trim(),
  )
  return lines.join(' ').replace(/\s+/g, ' ').trim()
}

// Follows a request value from the handler to the contract that checks it.
function tracer(checker) {
  const follow = (symbol) =>
    symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  const symbolOf = (node) => follow(checker.getSymbolAtLocation(node))
  const isContract = (symbol) =>
    symbol?.valueDeclaration
      ?.getSourceFile()
      .fileName.split(sep)
      .join('/')
      .includes('/packages/contracts/src/') && ts.isVariableDeclaration(symbol.valueDeclaration)

  function contractOf(node, bound) {
    if (!ts.isIdentifier(node)) return
    const symbol = symbolOf(node)
    if (bound.has(symbol)) return bound.get(symbol)
    if (isContract(symbol)) return symbol.name
  }
  function carries(node, value) {
    while (
      ts.isAsExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isNonNullExpression(node)
    )
      node = node.expression
    if (ts.isIdentifier(node)) return value.has(symbolOf(node))
    if (ts.isBinaryExpression(node)) return carries(node.left, value)
    if (ts.isObjectLiteralExpression(node))
      return node.properties.some((p) => ts.isSpreadAssignment(p) && carries(p.expression, value))
    return false
  }
  function bodyOf(symbol) {
    const made = symbol?.valueDeclaration ?? symbol?.declarations?.find((d) => d.body)
    if (!made) return
    if (ts.isVariableDeclaration(made) || ts.isPropertyDeclaration(made)) {
      const value = made.initializer
      return value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
        ? value
        : undefined
    }
    return made.body ? made : undefined
  }
  // `found` collects contract names, and `binary` when the value has to be plain bytes.
  function trace(fn, symbol, found, bound = new Map(), seen = new Set(), depth = 0) {
    if (!symbol || depth > 6 || seen.has(symbol)) return found
    seen.add(symbol)
    const value = new Set([symbol])
    const visit = (node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        carries(node.initializer, value)
      )
        value.add(symbolOf(node.name))
      if (ts.isCallExpression(node)) {
        const { expression: callee, arguments: args } = node
        const at = args.findIndex((arg) => carries(arg, value))
        if (at >= 0) {
          const checks =
            ts.isPropertyAccessExpression(callee) &&
            /^(safeP|p)arse(Async)?$/.test(callee.name.text)
          const contract = checks && contractOf(callee.expression, bound)
          if (contract) found.add(contract)
          else if (callee.getText() === 'Buffer.isBuffer') found.binary = true
          else if (!checks) {
            const called = symbolOf(ts.isPropertyAccessExpression(callee) ? callee.name : callee)
            const target = bodyOf(bound.get(called) ?? called)
            const into = target?.parameters[at]
            if (into && ts.isIdentifier(into.name)) {
              // A contract or a function can itself be handed to the next function.
              const inner = new Map()
              target.parameters.forEach((p, i) => {
                if (!args[i] || !ts.isIdentifier(args[i])) return
                const passed = contractOf(args[i], bound) ?? symbolOf(args[i])
                if (typeof passed === 'string' || bodyOf(passed))
                  inner.set(symbolOf(p.name), passed)
              })
              trace(target, symbolOf(into.name), found, inner, seen, depth + 1)
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(fn.body)
    return found
  }
  // The domain function that does the work. Its name and comment say what the route is for.
  function worker(fn) {
    let found
    const visit = (node) => {
      if (found) return
      if (ts.isIdentifier(node) && !helpers.test(node.text)) {
        const symbol = symbolOf(node)
        const file = symbol?.declarations?.[0]?.getSourceFile().fileName ?? ''
        if (/packages[\\/]domain[\\/]src/.test(file) && bodyOf(symbol)) found = symbol
      }
      ts.forEachChild(node, visit)
    }
    visit(fn.body)
    const made = found?.declarations?.[0]
    if (!made) return { name: '', note: '' }
    const note = commentAbove(ts.isVariableDeclaration(made) ? made.parent.parent : made)
    return { name: found.name, note }
  }
  return { trace, symbolOf, worker }
}

// Turns the type of an answer into a schema, as it looks after JSON.
function answers(checker, schemas) {
  const plain = new Map()
  const named = new Map()
  const nameOf = (type) => {
    const symbol = type.aliasSymbol ?? type.symbol
    const file = symbol?.declarations?.[0]?.getSourceFile().fileName ?? ''
    if (!symbol || symbol.name.startsWith('__') || !/packages[\\/]contracts/.test(file)) return
    if (type.aliasTypeArguments?.length || type.typeArguments?.length) return
    return symbol.name.charAt(0).toUpperCase() + symbol.name.slice(1)
  }
  function shape(type, at, depth, open) {
    const F = ts.TypeFlags
    if (type.flags & (F.Any | F.Unknown | F.Never)) return {}
    if (type.flags & F.Null) return { type: 'null' }
    if (type.flags & (F.Undefined | F.Void)) return undefined
    if (type.isStringLiteral()) return { type: 'string', enum: [type.value] }
    if (type.isNumberLiteral()) return { type: 'number', enum: [type.value] }
    if (type.flags & F.BooleanLiteral)
      return { type: 'boolean', enum: [checker.typeToString(type) === 'true'] }
    if (type.flags & F.BooleanLike) return { type: 'boolean' }
    if (type.flags & F.NumberLike) return { type: 'number' }
    if (type.flags & (F.StringLike | F.BigIntLike)) return { type: 'string' }
    if (type.isUnion()) return union(type, at, depth, open)
    if (type.flags & F.TypeParameter) {
      const limit = checker.getBaseConstraintOfType(type)
      return limit && limit !== type ? shape(limit, at, depth, open) : {}
    }
    if (type.symbol?.name === 'Date') return { type: 'string', format: 'date-time' }
    if (/^(Buffer|Uint8Array|Readable|StreamableFile)$/.test(type.symbol?.name ?? ''))
      return { type: 'string', format: 'binary' }
    if (checker.isTupleType(type))
      return {
        type: 'array',
        prefixItems: checker.getTypeArguments(type).map((t) => shape(t, at, depth + 1, open) ?? {}),
      }
    if (checker.isArrayType(type))
      return {
        type: 'array',
        items: shape(checker.getTypeArguments(type)[0], at, depth, open) ?? {},
      }
    if (type.getCallSignatures().length) return undefined
    return object(type, at, depth, open)
  }
  function union(type, at, depth, open) {
    const parts = type.types.filter(
      (t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)),
    )
    if (parts.length && parts.every((t) => t.isStringLiteral()))
      return { type: 'string', enum: parts.map((t) => t.value) }
    if (parts.length && parts.every((t) => t.isNumberLiteral()))
      return { type: 'number', enum: parts.map((t) => t.value) }
    const some = []
    let bool = false
    const texts = []
    for (const part of parts) {
      if (part.flags & ts.TypeFlags.BooleanLiteral) bool = true
      else if (part.isStringLiteral()) texts.push(part.value)
      else some.push(shape(part, at, depth, open))
    }
    if (texts.length) some.unshift({ type: 'string', enum: texts })
    // `true` alone keeps its value. Both halves are a plain yes or no.
    if (bool) {
      const halves = parts.filter((t) => t.flags & ts.TypeFlags.BooleanLiteral)
      some.unshift(halves.length > 1 ? { type: 'boolean' } : shape(halves[0], at, depth, open))
    }
    const unique = [...new Map(some.filter(Boolean).map((s) => [JSON.stringify(s), s])).values()]
    if (unique.length < 2) return unique[0]
    const empty = unique.find((s) => s.type === 'null')
    const rest = unique.filter((s) => s !== empty)
    if (empty && rest.length === 1 && typeof rest[0].type === 'string' && !rest[0].enum)
      return { ...rest[0], type: [rest[0].type, 'null'] }
    return { anyOf: unique }
  }
  function object(type, at, depth, open) {
    const name = nameOf(type)
    if (name) {
      if (!named.has(type)) {
        let key = name
        // A request and an answer can share a name but not a shape.
        while (schemas[key]) key += 'Answer'
        named.set(type, key)
        schemas[key] = {}
        schemas[key] = properties(type, at, 0, [type])
      }
      return { $ref: '#/components/schemas/' + named.get(type) }
    }
    if (open.includes(type) || depth > 8) return { type: 'object' }
    if (plain.has(type)) return structuredClone(plain.get(type))
    const made = properties(type, at, depth, [...open, type])
    plain.set(type, made)
    return made
  }
  function properties(type, at, depth, open) {
    const made = { type: 'object' }
    const required = []
    for (const property of checker.getPropertiesOfType(type)) {
      if (property.name.startsWith('__')) continue
      const kind = checker.getTypeOfSymbolAtLocation(property, at)
      const described = shape(kind, at, depth + 1, open)
      if (!described) continue
      ;(made.properties ??= {})[property.name] = described
      const absent =
        property.flags & ts.SymbolFlags.Optional ||
        (kind.isUnion() && kind.types.some((t) => t.flags & ts.TypeFlags.Undefined))
      if (!absent) required.push(property.name)
    }
    if (required.length) made.required = required
    const rest = checker.getIndexTypeOfType(type, ts.IndexKind.String)
    if (rest) made.additionalProperties = shape(rest, at, depth + 1, open) ?? {}
    return made
  }
  const typeOf = (type, at) => shape(type, at, 0, [])
  return {
    typeOf,
    answer(fn) {
      const type = checker.getSignatureFromDeclaration(fn).getReturnType()
      return typeOf(checker.getAwaitedType(type) ?? type, fn)
    },
  }
}

// Every contract as a named schema, so a route points to it and its parts are written once.
async function contracts() {
  const require = createRequire(join(root, 'packages/contracts/package.json'))
  const { z } = require('zod')
  const all = require(join(root, 'packages/contracts/dist/index.js'))
  const registry = z.registry()
  const taken = new Set()
  for (const [name, value] of Object.entries(all))
    if (value instanceof z.ZodType && !taken.has(value)) {
      taken.add(value)
      registry.add(value, { id: name })
    }
  const { schemas } = z.toJSONSchema(registry, {
    io: 'input',
    unrepresentable: 'any',
    uri: (id) => '#/components/schemas/' + id,
  })
  const tidy = (value) => {
    if (Array.isArray(value)) return value.map(tidy)
    if (!value || typeof value !== 'object') return value
    const made = {}
    for (const [key, inner] of Object.entries(value)) {
      if (key === '$schema' || key === '$id' || key === 'id') {
        if (typeof inner === 'string') continue
      }
      made[key] = tidy(inner)
    }
    // The format already says it, in fewer words than the pattern.
    if (made.format && typeof made.pattern === 'string') delete made.pattern
    // Zod writes the widest whole number as a limit, which only adds noise.
    if (made.maximum === Number.MAX_SAFE_INTEGER) delete made.maximum
    if (made.minimum === Number.MIN_SAFE_INTEGER) delete made.minimum
    for (const list of [made.oneOf, made.anyOf])
      for (const option of list ?? []) {
        // A command that covers many actions reads better with the action as its name.
        const key = ['action', 'kind', 'type', 'step'].find(
          (k) => typeof option.properties?.[k]?.const === 'string',
        )
        if (key) option.title ??= option.properties[key].const
      }
    return made
  }
  // Two names for one schema: the second one points to the first.
  const alias = {}
  for (const [name, value] of Object.entries(all))
    if (value instanceof z.ZodType) alias[name] = registry.get(value)?.id ?? name
  return { schemas: tidy(schemas), alias }
}

const openPath =
  /^\/(health|public\/|hooks\/|auth\/oidc\/|auth\/app\/|auth\/family\/|learning\/media\/)/
const statuses = {
  400: 'A detail is missing or not valid. The message says which.',
  401: 'Not signed in, or the session has ended.',
  403: 'The signed-in person has no access to this.',
  404: 'Not found in this school.',
  409: 'Someone else changed the record, or it already exists.',
  429: 'Too many requests.',
}

export async function describeApi() {
  const built = program()
  const checker = built.getTypeChecker()
  const { trace, symbolOf, worker } = tracer(checker)
  const { schemas: requests, alias } = await contracts()
  const schemas = { ...requests }
  const { answer, typeOf } = answers(checker, schemas)
  const paths = {}
  const tags = new Set()
  const gaps = []
  const ids = new Set()
  const ref = (name) => ({ $ref: '#/components/schemas/' + alias[name] })
  const resolved = (schema) => {
    while (schema?.$ref) schema = schemas[schema.$ref.split('/').at(-1)]
    return schema
  }

  for (const source of built.getSourceFiles()) {
    if (!source.fileName.endsWith('.controller.ts')) continue
    for (const owner of source.statements.filter(ts.isClassDeclaration)) {
      const controller = decorators(owner).find((d) => d.name === 'Controller')
      if (!controller) continue
      const prefix = text(controller.args[0]) ?? ''
      const tag = areas[owner.name.text] ?? sentence(words(owner.name.text))
      for (const fn of owner.members.filter(ts.isMethodDeclaration)) {
        const marks = decorators(fn)
        const route = marks.find((d) => verbs[d.name])
        if (!route) continue
        const verb = verbs[route.name]
        const path = ('/' + [prefix, text(route.args[0])].filter(Boolean).join('/')).replace(
          /\/+/g,
          '/',
        )
        const url = path.replace(/:(\w+)/g, '{$1}')
        const place = `${verb.toUpperCase()} ${path}`
        const local = marks.some((d) => d.name === 'UseGuards')
        const parameters = []
        const operation = { tags: [tag] }
        tags.add(tag)
        let signedIn = false
        let takesBody = false

        for (const p of fn.parameters) {
          const mark = decorators(p)[0]
          const name = text(mark?.args[0])
          const traced = trace(fn, symbolOf(p.name), new Set())
          const contract = () => [...traced]
          if (mark?.name === 'Headers' && name === 'authorization') signedIn = true
          else if (mark?.name === 'Headers' && name && name !== 'user-agent')
            parameters.push({ name, in: 'header', required: true, schema: { type: 'string' } })
          else if (mark?.name === 'Param' && name) {
            const [found] = contract()
            parameters.push({
              name,
              in: 'path',
              required: true,
              schema: found ? ref(found) : { type: 'string' },
            })
          } else if (mark?.name === 'Query' && name)
            parameters.push({ name, in: 'query', schema: { type: 'string' } })
          else if (mark?.name === 'Query') {
            const found = contract()
            if (!found.length) gaps.push(place + ' query')
            for (const each of found) {
              const schema = resolved(ref(each))
              const required = new Set(schema.required)
              for (const [key, value] of Object.entries(schema.properties ?? {}))
                if (!parameters.some((x) => x.in === 'query' && x.name === key))
                  parameters.push({
                    name: key,
                    in: 'query',
                    ...(required.has(key) ? { required: true } : {}),
                    schema: value,
                  })
            }
          } else if (mark?.name === 'Body') {
            takesBody = true
            const binary = traced.binary || /Buffer/.test(p.type?.getText() ?? '')
            const found = contract()
            // An outside service decides the shape of what it sends.
            const loose =
              p.type?.kind === ts.SyntaxKind.UnknownKeyword
                ? { type: 'object' }
                : typeOf(checker.getNonNullableType(checker.getTypeAtLocation(p)), fn)
            if (!found.length && !binary) gaps.push(place + ' body')
            const schema = binary
              ? undefined
              : found.length > 1
                ? { anyOf: found.map(ref) }
                : found.length
                  ? ref(found[0])
                  : loose
            operation.requestBody = {
              required: true,
              content: binary
                ? { 'application/octet-stream': {} }
                : { 'application/json': { schema } },
            }
          }
        }
        for (const [, name] of path.matchAll(/:(\w+)/g))
          if (!parameters.some((p) => p.in === 'path' && p.name === name))
            parameters.push({ name, in: 'path', required: true, schema: { type: 'string' } })

        const note = commentAbove(fn)
        const work =
          byAddress.test(owner.name.text) && !/^\/erp\//.test(path)
            ? { name: '', note: '' }
            : worker(fn)
        const parts = path.split('/').filter((part) => part && !part.startsWith(':'))
        operation.summary = names[place] ?? title(work.name || parts.slice(-2).join(' ') || 'root')
        const more = [
          note,
          work.note !== note ? work.note : '',
          local ? 'Only with the built-in sign-in. Keycloak replaces this route.' : '',
          path.startsWith('/hooks/')
            ? 'Called by an outside service. Its signature or secret is checked instead of a session.'
            : '',
          `Code: \`apps/api/src/${source.fileName.split('/').at(-1)}\``,
        ]
        operation.description = more.filter(Boolean).join('\n\n')

        let id = owner.name.text.replace(/Controller$/, '') + '_' + fn.name.getText()
        while (ids.has(id)) id += '_'
        ids.add(id)
        operation.operationId = id
        if (parameters.length) operation.parameters = parameters
        operation.security =
          signedIn && !openPath.test(path) ? [{ session: [] }, { token: [] }] : []

        const code = text(marks.find((d) => d.name === 'HttpCode')?.args[0])
        const status = code ?? marks.find((d) => d.name === 'HttpCode')?.args[0]?.getText()
        const headers = marks.filter((d) => d.name === 'Header')
        const media = text(headers.find((h) => text(h.args[0]) === 'Content-Type')?.args[1])
        const writes = fn.parameters.some(
          (p) =>
            decorators(p).some((d) => d.name === 'Res') &&
            !decorators(p).some((d) => d.args[0]?.getText().includes('passthrough')),
        )
        const schema = writes ? undefined : answer(fn)
        const good = {
          description: writes ? 'A file, or a redirect to the next page.' : 'Done.',
        }
        if (schema)
          good.content =
            schema.format === 'binary'
              ? { 'application/octet-stream': {} }
              : { [media ?? 'application/json']: { schema } }
        operation.responses = { [status ?? (verb === 'post' ? 201 : 200)]: good }
        const errors = [429]
        if (takesBody || parameters.length) errors.push(400, 404)
        if (operation.security.length) errors.push(401, 403)
        if (takesBody && operation.security.length) errors.push(409)
        for (const error of errors)
          operation.responses[error] = { $ref: '#/components/responses/' + error }

        paths[url] ??= {}
        if (paths[url][verb]) throw Error('Two handlers answer ' + place)
        paths[url][verb] = operation
      }
    }
  }

  // Only the schemas that a route reaches.
  const used = new Set()
  const reach = (value) => {
    if (!value || typeof value !== 'object') return
    for (const [key, inner] of Object.entries(value))
      if (key === '$ref' && typeof inner === 'string' && inner.includes('/schemas/')) {
        const name = inner.split('/').at(-1)
        if (!schemas[name]) throw Error('Unknown schema ' + name)
        if (!used.has(name)) {
          used.add(name)
          reach(schemas[name])
        }
      } else reach(inner)
  }
  reach(paths)
  const order = (record) =>
    Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  const document = {
    openapi: '3.1.0',
    info: {
      title: 'CampusWeave API',
      version: JSON.parse(readFileSync(join(root, 'apps/api/package.json'), 'utf8')).version,
      description:
        'Made from the code by `pnpm reference`. The browser reaches these routes under `/api` on ' +
        'the address of the app. The school always comes from the session, never from a request.',
    },
    servers: [
      { url: '/api', description: 'Through any CampusWeave app' },
      { url: 'http://127.0.0.1:4010', description: 'The API itself, on this computer' },
    ],
    tags: [...tags].sort().map((name) => ({ name })),
    paths: order(paths),
    components: {
      securitySchemes: {
        session: {
          type: 'apiKey',
          in: 'cookie',
          name: 'tc_session_web',
          description:
            'Set at sign-in. Each app address has its own name. Requests that change something also ' +
            'send the header `x-campus-request: 1`.',
        },
        token: { type: 'http', scheme: 'bearer', description: 'The phone app and local sign-in.' },
      },
      responses: Object.fromEntries(
        Object.entries(statuses).map(([code, description]) => [
          code,
          {
            description,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Failure' } } },
          },
        ]),
      ),
      schemas: order({
        ...Object.fromEntries([...used].map((name) => [name, schemas[name]])),
        Failure: {
          type: 'object',
          properties: { statusCode: { type: 'integer' }, message: { type: 'string' } },
          required: ['statusCode', 'message'],
        },
      }),
    },
  }
  return { document, gaps }
}
