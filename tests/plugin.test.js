import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import vm from "node:vm"
import plugin, { preferences, patchTransport, activeGuideView, findView } from "../src/index.js"

function storage() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  }
}

test("per-game preference survives reload and can inherit again", () => {
  const store = storage()
  const prefs = preferences(store, 1)
  prefs.set(1372280, "polish")
  prefs.set("default", "japanese")
  assert.equal(preferences(store, 1).effective(1372280), "polish")
  assert.equal(preferences(store, 2).effective(1372280), "english")
  assert.equal(prefs.effective(22), "japanese")
  prefs.set(1372280, "inherit")
  assert.equal(prefs.effective(1372280), "japanese")
})

const method = "PublishedFile.QueryFiles#1"
const original = { appid: 1372280, filetype: 11, query_type: 3, days: 7, requiredtags: ["polish"],
  return_vote_data: true, return_short_description: true, strip_description_bbcode: true }

function request(data) {
  const body = new Proxy({ toObject: () => data }, {
    get: (obj, key) => obj[key] ?? (value => { data[key.slice(4)] = value })
  })
  return { Body: () => body }
}

test("only changes the guide language and restores SendMsg", () => {
  const prefs = preferences(storage(), 1)
  const transport = { SendMsg(name, req) { return req.Body().toObject() } }
  const send = transport.SendMsg
  const undo = patchTransport(transport, prefs)
  const run = (fields, name = method) => transport.SendMsg(name, request({ ...original, ...fields }))
  assert.deepEqual(run({}), { ...original, requiredtags: ["english"] })
  for (const fields of [{ filetype: 0 }, { days: 30 }, { query_type: 0 }, { requiredtags: ["english", "Maps"] }]) {
    assert.deepEqual(run(fields), { ...original, ...fields })
  }
  assert.deepEqual(run({}, "PublishedFile.GetUserFiles#1"), original)
  prefs.set(1372280, "all")
  assert.deepEqual(run({}).requiredtags, [])
  prefs.set(1372280, "steam")
  assert.deepEqual(run({}), original)
  undo()
  assert.equal(transport.SendMsg, send)
})

test("category tags combine with languages and sorting without affecting other games", () => {
  const store = storage()
  const prefs = preferences(store, 1)
  const transport = { SendMsg: (_, req) => req.Body().toObject() }
  patchTransport(transport, preferences(store, 1))
  const run = (appid = 2753970) => transport.SendMsg(method, request({ ...original, appid }))
  const modding = "Modding or Configuration"
  prefs.set(2753970, "all")
  prefs.setFilters(2753970, { tags: [modding], sort: "trend", days: 30 })
  assert.deepEqual(run().requiredtags, [modding])
  assert.equal(run().days, 30)
  assert.equal(run().match_all_tags, true)
  prefs.set(2753970, "steam")
  assert.deepEqual(run().requiredtags, ["polish", modding])
  prefs.set(2753970, "inherit")
  for (const [sort, type] of [["rated", 0], ["recent", 1]]) {
    prefs.setFilters(2753970, { tags: [modding, "Secrets"], sort, days: 30 })
    const data = run()
    assert.deepEqual(data.requiredtags, ["english", modding, "Secrets"])
    assert.equal(data.query_type, type)
    assert.equal(data.days, 0)
    assert.equal(prefs.filters(2753970).days, 30)
  }
  assert.deepEqual(run(original.appid), { ...original, requiredtags: ["english"] })
  prefs.setFilters(2753970, { tags: ["invalid"], sort: "invalid", days: 999 })
  assert.deepEqual(prefs.filters(2753970), { tags: [], sort: "trend", days: 7 })
})

test("Steam navigation locates Popular from Favorites without CSS or a global query client", () => {
  const element = { firstElementChild: {}, parentElement: {} }
  Object.defineProperty(element, "__reactFiber$test", { value: {
    memoizedProps: { type: "Popular", appid: 456, useGuidesQuery() {} }
  } })
  const popular = { NavKey: "Popular", Element: element }
  const favorite = { NavKey: "Favorites", Parent: { GetChildren: () => [[favorite, popular], 0] } }
  for (const Parent of [favorite, popular]) {
    const view = activeGuideView({ GetLastFocusedNode: () => ({ Parent }) })
    assert.equal(view.id, 456)
    assert.equal(view.navigation, popular)
  }
  assert.equal(findView({ querySelectorAll: () => [{ firstElementChild: {} }, element] }).id, 456)
})

test("Popular Guides button opens a filter with A or click in a separate popup, Apply refreshes only this app", async () => {
  const events = new Map()
  const calls = []
  const client = {
    getQueryCache: () => ({ find: () => ({ state: { fetchStatus: "fetching" } }) }),
    cancelQueries: async filter => calls.push(filter),
    invalidateQueries: async filter => calls.push(filter)
  }
  let button, registered, properties, tick
  const list = { nodeType: 1, isConnected: true, firstElementChild: {} }
  const popular = { firstElementChild: { after(element) { button = element } } }
  const navigation = {
    Element: popular,
    Tree: {
      CreateNode(parent) {
        assert.equal(parent, navigation)
        return { SetProperties(props) { properties = props } }
      },
      RegisterNavigationItem(node, element) {
        registered = element
        return () => { registered = undefined }
      }
    }
  }
  const section = {
    memoizedProps: { type: "Popular", appid: 123, useGuidesQuery() {}, onActivateGuide() {} },
    memoizedState: { memoizedState: [page => calls.push(page), [null, "Popular_123_page_HistoryValue"]] },
    return: { stateNode: list, return: { memoizedProps: { value: client } } }
  }
  list.lastElementChild = popular
  popular.__reactFiber$test = { return: { memoizedProps: { value: navigation }, return: section } }
  globalThis.document = { documentElement: { lang: "pl" }, querySelectorAll: () => [] }
  list.ownerDocument = popular.ownerDocument = {
    querySelectorAll: () => [popular],
    createElement: () => ({
      style: {}, isConnected: true,
      append(a,b) { this.firstElementChild = a; this.lastElementChild = b },
      addEventListener(name, fn) { events.set(name, fn) },
      click() { this.onclick({ preventDefault() {}, stopPropagation() {} }) },
      remove() { this.isConnected = false }
    })
  }
  let dialog, close, opens = 0, closes = 0, render, state, cursor, resolveClose
  const press = (is_repeat = false) => events.get("vgp_onok")({
    detail: { is_repeat }, preventDefault() {}, stopPropagation() {}
  })
  globalThis.window = {
    g_PopupManager: { GetPopups: () => [{ root_element: list }] },
    DFLModules: { findModule: () => ({ getQueryCache() { throw Error("wrong client") } }) },
    localStorage: storage(), setInterval(fn) { tick = fn }, clearInterval() {},
    DFL: { Focusable: "focusable", DropdownItem: "dropdown", showModal(element, owner, options) {
      opens++
      if (opens === 1) button.click()
      close = options.fnOnClose
      state = []
      render = () => {
        cursor = 0
        dialog = element.type(element.props)
      }
      render()
      return {
        Close() { closes++ },
        ClosedPromise: new Promise(resolve => { resolveClose = resolve })
      }
    } },
    SP_REACT: { createElement: (type, props, ...children) => ({ type, props, children }),
      useEffect() {}, useState(init) {
        const index = cursor++
        state[index] ??= init()
        return [state[index], next => {
          state[index] = typeof next === "function" ? next(state[index]) : next
          render()
        }]
      } }
  }
  const instance = plugin()
  assert.deepEqual(calls.shift(), { queryKey: ["popularguides_123"], type: "inactive", refetchType: "none" })
  tick()
  assert.equal(registered, button)
  assert.equal(properties.focusable, true)
  assert.equal(button.firstElementChild.textContent, "Zmień filtry")
  assert.equal(button.lastElementChild.textContent, "English")
  press(true)
  assert.equal(opens, 0)
  button.click()
  press()
  button.click()
  tick()
  assert.equal(opens, 1)
  const select = (index, data) => dialog.children[index].props.onChange({ data })
  const prefs = preferences(window.localStorage, "local")
  const choices = () => dialog.children[4].children[2].children
  const checkbox = tag => choices().find(item => item.props.navKey === tag)
  const toggle = tag => checkbox(tag).props.onActivate()
  assert.equal(choices().filter(item => item.props.role === "checkbox").length, 17)
  assert.equal(dialog.children.filter(item => item.type === "dropdown").length, 3)
  toggle("Secrets")
  assert.equal(checkbox("Secrets").props["aria-checked"], true)
  const staleClose = close
  dialog.props.closeModal()
  dialog.props.closeModal()
  assert.equal(closes, 1)
  press()
  assert.equal(opens, 1)
  resolveClose()
  await Promise.resolve()
  button.click()
  assert.equal(opens, 1)
  assert.deepEqual(prefs.filters(123).tags, [])
  await new Promise(resolve => setTimeout(resolve, 320))
  press()
  assert.equal(opens, 2)
  staleClose()
  button.click()
  assert.equal(opens, 2)
  assert.equal(dialog.props.strTitle, "Filtry przewodników")
  assert.equal(checkbox("Secrets").props["aria-checked"], false)
  toggle("Secrets")
  toggle("Workshop")
  assert.equal(choices().filter(item => item.props["aria-checked"]).length, 2)
  choices().at(-1).props.onActivate()
  assert.equal(choices().filter(item => item.props["aria-checked"]).length, 0)
  toggle("Achievements")
  toggle("Workshop")
  toggle("Workshop")
  select(3, 90)
  select(2, "recent")
  assert.equal(dialog.children[3], false)
  dialog.props.onOK()
  dialog.props.onOK()
  dialog.props.closeModal()
  close()
  press()
  assert.equal(opens, 2)
  assert.equal(closes, 2)
  assert.deepEqual(prefs.filters(123), { tags: ["Achievements"], sort: "recent", days: 90 })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, [1, { queryKey: ["popularguides_123"] }, { queryKey: ["popularguides_123"] }])
  instance.onDismount()
  assert.equal(registered, undefined)
  assert.equal(button.isConnected, false)
})

const dir = process.env.STEAM_UI
test("installed Steam popular guides request", { skip: !dir }, async () => {
  const file = readdirSync(dir).filter(name => name.endsWith(".js")).find(name =>
    readFileSync(join(dir, name), "utf8").includes("Failed FetchPopularGuides"))
  assert.ok(file)
  const source = readFileSync(join(dir, file), "utf8")
  const end = source.indexOf("Failed FetchPopularGuides")
  const fn = source.slice(source.lastIndexOf("async function ", end), source.indexOf("`}", end) + 2)
  const data = {}
  const transport = { SendMsg() { return { GetEResult: () => 1, Body: () => ({ toObject: () => ({ total: 15 }) }) } } }
  patchTransport(transport, preferences(storage(), 1))
  const getGuides = vm.runInNewContext("(" + fn + ")", {
    dn: { Init: () => request(data) }, ZV: {}, O: { LANGUAGE: "polish" }, kt: { PerDay: 86400 },
    kF: { CMInterface: { GetServiceTransport: () => transport } },
    eH: { QueryFiles: (service, msg) => service.SendMsg(method, msg) }
  })
  const result = await getGuides(1372280, 2, 10, [5])
  assert.equal(result.totalpages, 2)
  assert.deepEqual(data.requiredtags, ["english"])
  assert.deepEqual(data.excluded_content_descriptors, [5])
  assert.equal(data.page, 2)
  const css = readFileSync(join(dir, "css", file.replace(".js", ".css")), "utf8")
  assert.ok(css.includes(".sfH-wRCqmOA-"))
})
