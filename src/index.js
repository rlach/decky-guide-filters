const languages = {
  english: "English", polish: "Polski", german: "Deutsch", french: "Français",
  spanish: "Español", latam: "Español (Latinoamérica)", italian: "Italiano",
  portuguese: "Português", brazilian: "Português (Brasil)", dutch: "Nederlands",
  danish: "Dansk", swedish: "Svenska", norwegian: "Norsk", finnish: "Suomi",
  czech: "Čeština", hungarian: "Magyar", romanian: "Română", turkish: "Türkçe",
  greek: "Ελληνικά", bulgarian: "Български", ukrainian: "Українська",
  russian: "Русский", arabic: "العربية", indonesian: "Bahasa Indonesia",
  malay: "Bahasa Melayu", vietnamese: "Tiếng Việt", thai: "ไทย",
  japanese: "日本語", koreana: "한국어", schinese: "简体中文", tchinese: "繁體中文"
}

const categories = {
  Achievements: "Osiągnięcia", Characters: "Postacie", Classes: "Klasy", "Co-op": "Kooperacja",
  Crafting: "Wytwarzanie", "Game Modes": "Tryby gry", "Gameplay Basics": "Podstawy rozgrywki",
  Loot: "Łupy", "Maps or Levels": "Mapy lub poziomy", "Modding or Configuration": "Mody lub konfiguracja",
  Multiplayer: "Gra wieloosobowa", Secrets: "Sekrety", "Story or Lore": "Fabuła lub świat gry",
  Trading: "Handel", Walkthroughs: "Solucje", Weapons: "Broń", Workshop: "Warsztat"
}
const sortTypes = { trend: 3, rated: 0, recent: 1 }
const periods = [1, 7, 30, 90, 180, 365]

export function preferences(storage, account) {
  const prefix = `decky-guides.v1.${account}.`
  function get(id = "default") {
    const value = storage.getItem(prefix + id)
    if (value === "steam" || value === "all" || Object.hasOwn(languages, value)) return value
    return id === "default" ? "english" : "inherit"
  }
  return {
    get,
    filters(id) {
      let saved
      try { saved = JSON.parse(storage.getItem(prefix + "filters." + id)) } catch {}
      return {
        tags: Object.keys(categories).filter(tag => Array.isArray(saved?.tags) && saved.tags.includes(tag)),
        sort: Object.hasOwn(sortTypes, saved?.sort) ? saved.sort : "trend",
        days: periods.includes(saved?.days) ? saved.days : 7
      }
    },
    setFilters(id, filters) {
      storage.setItem(prefix + "filters." + id, JSON.stringify(filters))
    },
    effective(id) {
      const language = get(id)
      return language === "inherit" ? get() : language
    },
    set(id, language) {
      if (language === "inherit") storage.removeItem(prefix + id)
      else storage.setItem(prefix + id, language)
    }
  }
}

export function patchTransport(transport, prefs) {
  const original = transport.SendMsg
  const own = Object.hasOwn(transport, "SendMsg")
  let enabled = true
  function send(method, request, ...args) {
    if (enabled && method === "PublishedFile.QueryFiles#1") {
      try {
        const body = request.Body()
        const data = body.toObject()
        if (data.filetype === 11 && data.query_type === 3 && data.days === 7 &&
            data.appid > 0 && data.requiredtags?.length === 1 && data.return_vote_data &&
            data.return_short_description && data.strip_description_bbcode) {
          const language = prefs.effective(data.appid)
          const { tags, sort, days } = prefs.filters(data.appid)
          const languages = language === "steam" ? data.requiredtags : language === "all" ? [] : [language]
          if (language !== "steam" || tags.length) body.set_requiredtags([...languages, ...tags])
          if (tags.length) body.set_match_all_tags(true)
          if (sort !== "trend") body.set_query_type(sortTypes[sort])
          if (sort !== "trend" || days !== 7) body.set_days(sort === "trend" ? days : 0)
        }
      } catch (error) {
        console.warn("[Guide Filters] Steam query unchanged", error)
      }
    }
    return original.call(this, method, request, ...args)
  }
  transport.SendMsg = send
  return () => {
    enabled = false
    if (transport.SendMsg !== send) return
    if (own) transport.SendMsg = original
    else delete transport.SendMsg
  }
}

function fiberOf(element) {
  if (!element) return
  const key = Object.getOwnPropertyNames(element).find(key => key.startsWith("__reactFiber$"))
  return element[key]
}

export function guideView(element, navigation) {
  if (!element?.firstElementChild) return
  let section, client, list
  for (let node = fiberOf(element); node; node = node.return) {
    const props = node.memoizedProps
    if (props?.value?.Element === element && props.value.Tree?.RegisterNavigationItem && props.value.Tree.CreateNode) {
      navigation = props.value
    }
    if (props?.type === "Popular" && props.appid && (props.useGuidesQuery || props.onActivateGuide)) {
      section = node
    }
    if (section && !list && node.stateNode?.nodeType === 1) list = node.stateNode
    for (const candidate of [props?.client, props?.value]) {
      if (candidate?.invalidateQueries && candidate.getQueryCache) client = candidate
    }
    if (list && client) break
  }
  if (!section) return
  list ??= element.parentElement
  if (!list) return
  const id = section.memoizedProps.appid
  const reset = () => {
    const key = `Popular_${id}_page_HistoryValue`
    for (let hook = section.memoizedState; hook; hook = hook.next) {
      const state = hook.memoizedState
      if (Array.isArray(state) && typeof state[0] === "function" && state[1]?.includes?.(key)) {
        state[0](1)
        return
      }
    }
  }
  return { id, list, client, reset, section: element, navigation }
}

export async function refresh(client, id) {
  if (!client) return
  const filter = { queryKey: [`popularguides_${id}`] }
  await client.cancelQueries(filter)
  await client.invalidateQueries(filter)
}

export function activeGuideView(tree) {
  for (let node = tree?.GetLastFocusedNode?.(); node; node = node.Parent) {
    if (node.NavKey === "Popular") return guideView(node.Element, node)
    if (node.NavKey === "Favorites") {
      const popular = node.Parent?.GetChildren?.()[0].find(child => child.NavKey === "Popular")
      return guideView(popular?.Element, popular)
    }
  }
}

export function findView(doc) {
  for (const section of doc.querySelectorAll(".sfH-wRCqmOA- > :last-child, ._1SSDbziOBzk-, .Focusable:nth-child(2) + .Focusable:last-child")) {
    if (section.getClientRects && !section.getClientRects().length) continue
    const view = guideView(section)
    if (view) return view
  }
}

export default function plugin() {
  const { DFL, SP_REACT: React } = window
  const { PanelSection, PanelSectionRow, DropdownItem, ConfirmModal, showModal } = DFL
  const h = React.createElement
  const account = window.communityStore?.CMInterface?.steamid?.GetAccountID?.() ?? window.g_AccountID ?? "local"
  const prefs = preferences(window.localStorage, account)
  let polish = document.documentElement.lang.startsWith("pl") || navigator.language.startsWith("pl")
  const t = (pl, en) => polish ? pl : en
  const label = value => value === "steam" ? t("Język Steam", "Steam language")
    : value === "all" ? t("Wszystkie języki", "All languages") : languages[value]
  let client, transport, unpatch, current, modal
  const initialized = new Set()
  let status = "0.1.4"
  const warn = error => {
    status = "0.1.4 · " + (error?.message ?? String(error)).slice(0, 100)
    console.warn("[Guide Filters]", error)
  }

  function dropdown(value, onChange, perGame) {
    const options = ["steam", "all", ...Object.keys(languages)].map(data => ({ data, label: label(data) }))
    if (perGame) options.unshift({ data: "inherit", label: t("Domyślny", "Default") + " · " + label(prefs.get()) })
    return h(DropdownItem, {
      label: perGame ? t("Język", "Language") : t("Domyślny język", "Default language"),
      rgOptions: options, selectedOption: value, onChange: option => onChange(option.data),
      layout: "below"
    })
  }

  function Settings() {
    const [value, setValue] = React.useState(() => prefs.get())
    const [diagnostics, setDiagnostics] = React.useState(status)
    React.useEffect(() => {
      const timer = window.setInterval(() => setDiagnostics(status), 500)
      return () => window.clearInterval(timer)
    }, [])
    return h(PanelSection, { title: t("Popularne przewodniki", "Popular guides") },
      h(PanelSectionRow, null, dropdown(value, next => {
        prefs.set("default", next)
        setValue(next)
        initialized.clear()
        if (current && prefs.get(current.id) === "inherit") apply(current)
      }, false)),
      h(PanelSectionRow, null, h("div", { style: { color: "#b8cbd9", fontSize: "14px", lineHeight: 1.45 } },
        t("W Przewodnikach wybierz „Zmień filtry” pod nagłówkiem popularnych przewodników. Ustawienie dotyczy tylko tej gry.",
          "Select “Change filters” under Popular Guides to override the language for one game."),
        h("div", { style: { marginTop: "10px", fontSize: "12px", opacity: .8 } }, diagnostics))))
  }

  function apply(view) {
    updateButton(view)
    view.reset()
    initialized.add(view.id)
    refresh(view.client ?? client, view.id).catch(warn)
  }

  function categoryPanel(tags, setFilters) {
    const title = t("Kategorie", "Categories")
    function toggle(tag) {
      setFilters(previous => {
        const selected = previous.tags
        const tags = selected.includes(tag) ? selected.filter(item => item !== tag) : [...selected, tag]
        return { ...previous, tags }
      })
    }

    return h("section", { style: { background: "#ffffff0d", borderRadius: 8, padding: 12, marginTop: 10 } },
      h("style", null, `
        .GuideFiltersChoice { display:flex; align-items:center; gap:9px; padding:7px; cursor:pointer; font-size:15px; line-height:1.2; border-radius:4px; color:#dce1ea }
        .GuideFiltersChoice:hover { background:#ffffff18 }
        .GuideFiltersChoice.gpfocus, .GuideFiltersChoice:focus-visible { background:#e4e9ef; color:#101822 }
        .GuideFiltersChoice .DialogCheckbox { display:grid; place-items:center; flex:none; margin:0; width:18px; height:18px; box-sizing:border-box }
        .GuideFiltersChoice[aria-checked=true] .DialogCheckbox { background:#1676ba; color:white }
      `),
      h("div", { style: { fontWeight: 600, fontSize: 18, marginBottom: 6 } },
        tags.length ? title + " (" + tags.length + ")" : title),
      h(DFL.Focusable, { "flow-children": "grid", role: "group", "aria-label": title,
        style: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 2 } },
        ...Object.keys(categories).map(tag => {
          const checked = tags.includes(tag)
          return h(DFL.Focusable, {
            key: tag, navKey: tag, className: "GuideFiltersChoice", role: "checkbox",
            "aria-checked": checked, focusable: true, onActivate: () => toggle(tag)
          }, h("span", { className: "DialogCheckbox", "aria-hidden": true },
            checked && h("svg", { width: 14, height: 14, viewBox: "0 0 16 16" },
              h("path", { d: "M2 8l4 4 8-9", fill: "none", stroke: "currentColor", strokeWidth: 2.4 }))),
          h("span", null, t(categories[tag], tag)))
        }),
        h(DFL.Focusable, { className: "GuideFiltersChoice", role: "button", focusable: true,
          onActivate: () => setFilters(previous => ({ ...previous, tags: [] })) },
          t("Wyczyść kategorie", "Clear categories"))))
  }

  function Filters({ view, session, ...props }) {
    const [value, setValue] = React.useState(() => prefs.get(view.id))
    const [filters, setFilters] = React.useState(() => prefs.filters(view.id))
    const { tags, sort, days } = filters
    return h(ConfirmModal, {
      ...props, strTitle: t("Filtry przewodników", "Guide filters"),
      strOKButtonText: t("Zastosuj", "Apply"), strCancelButtonText: t("Anuluj", "Cancel"),
      closeModal: () => {
        if (modal !== session || session.closing) return
        session.closing = true
        if (props.closeModal) props.closeModal()
        else session.handle?.Close?.()
        if (!session.handle?.ClosedPromise) session.finish()
      },
      onOK: () => {
        if (modal !== session || session.applied || session.closing) return
        session.applied = true
        prefs.set(view.id, value)
        prefs.setFilters(view.id, filters)
        if (current === view) apply(view)
      }
    }, h("div", { style: { marginBottom: "12px", color: "#b8cbd9" } },
      view.list.firstElementChild?.firstElementChild?.textContent),
      dropdown(value, setValue, true),
      h(DropdownItem, {
        label: t("Sortowanie", "Sort by"), selectedOption: sort,
        onChange: ({ data }) => setFilters(previous => ({ ...previous, sort: data })),
        rgOptions: [
          { data: "trend", label: t("Popularne", "Most popular") },
          { data: "rated", label: t("Najwyżej oceniane", "Top rated of all time") },
          { data: "recent", label: t("Najnowsze", "Most recent") }
        ]
      }),
      sort === "trend" && h(DropdownItem, {
        label: t("Okres popularności", "Trending period"), selectedOption: days,
        onChange: ({ data }) => setFilters(previous => ({ ...previous, days: data })),
        rgOptions: periods.map(data => ({ data, label: data === 1 ? t("1 dzień", "1 day") : data + t(" dni", " days") }))
      }),
      categoryPanel(tags, setFilters))
  }

  let reopenAfter = 0

  function open(view) {
    if (modal || current !== view || performance.now() < reopenAfter) return
    const session = {
      finish() {
        if (modal !== session) return
        modal = undefined
        reopenAfter = performance.now() + 300
      }
    }
    modal = session
    try {
      session.handle = showModal(h(Filters, { view, session }), view.list.ownerDocument.defaultView, {
        strTitle: "Guide Filters", fnOnClose: session.finish
      })
      session.handle?.ClosedPromise?.then(session.finish, session.finish)
    } catch (error) {
      session.finish()
      warn(error)
    }
  }

  function updateButton(view) {
    const title = t("Zmień filtry", "Change filters")
    view.button.firstElementChild.textContent = title
    view.button.lastElementChild.textContent = label(prefs.effective(view.id))
    view.node?.SetProperties({
      focusable: true, navKey: "guide-filters", actionDescriptionMap: { 1: title }
    })
  }

  function mount(view) {
    const { section, navigation, id } = view
    const doc = section.ownerDocument
    const button = view.button = doc.createElement("button")
    button.type = "button"
    button.className = "DialogButton Focusable"
    button.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;width:100%;padding:8px 12px;box-sizing:border-box;font-size:14px"
    const language = doc.createElement("span")
    language.style.cssText = "opacity:.8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"
    button.append(doc.createElement("span"), language)
    function activate(event) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.detail?.is_repeat) open(view)
    }
    button.onclick = activate
    button.addEventListener("vgp_onok", activate)
    button.addEventListener("vgp_onfocus", () => button.classList.add("gpfocus"))
    button.addEventListener("vgp_onblur", () => button.classList.remove("gpfocus"))
    section.firstElementChild.after(button)
    let unregister
    view.dispose = () => {
      unregister?.()
      button.remove()
    }
    if (navigation) view.node = navigation.Tree.CreateNode(navigation, navigation.m_FocusRing)
    updateButton(view)
    if (navigation) {
      unregister = navigation.Tree.RegisterNavigationItem(view.node, button)
    } else {
      warn("Steam navigation unavailable for Popular Guides")
    }
    client = view.client ?? client
    if (client && !initialized.has(id)) {
      initialized.add(id)
      const query = client.getQueryCache().find({ queryKey: [`popularguides_${id}`], exact: false, type: "active" })
      if (query?.state.fetchStatus !== "fetching") refresh(client, id).catch(warn)
      else client.invalidateQueries({ queryKey: [`popularguides_${id}`], type: "inactive", refetchType: "none" }).catch(warn)
    }
  }

  function sync() {
    try {
      const next = window.communityStore?.CMInterface?.GetServiceTransport?.()
      if (next && next !== transport && typeof next.SendMsg === "function") {
        unpatch?.()
        unpatch = patchTransport(next, prefs)
        transport = next
        initialized.clear()
        if (current?.list.isConnected) refresh(current.client ?? client, current.id).catch(warn)
      }
      if (modal || (current?.button?.isConnected && current.button.getClientRects?.().length !== 0)) return
      current?.dispose()
      current = undefined
      const context = window.SteamUIStore?.NavigationManager?.GetActiveContext?.()
      const tree = context?.m_LastActiveNavTree
      let view = activeGuideView(tree)
      let source = "nav"
      if (!view) {
        const docs = new Set([tree?.Root?.Element?.ownerDocument, context?.ActiveWindow?.document,
          context?.RootWindow?.document, document])
        for (const popup of window.g_PopupManager?.GetPopups?.() ?? []) {
          try {
            docs.add(popup.root_element?.ownerDocument ?? popup.window?.document)
          } catch {}
        }
        docs.delete(undefined)
        for (const doc of docs) {
          try {
            view = findView(doc)
            if (view) break
          } catch (error) { warn(error) }
        }
        source = "DOM"
        if (!view) {
          if (!status.includes("AppID")) status = `0.1.4 · windows ${docs.size} · nav ${tree ? "on" : "off"}`
          return
        }
      }
      current = view
      status = `0.1.4 · AppID ${view.id} · ${source} · pad ${view.navigation ? "on" : "off"}`
      mount(view)
    } catch (error) {
      warn(error)
    }
  }

  try {
    client = window.DFLModules?.findModule(m => m?.constructor?.prototype !== m && typeof m?.invalidateQueries === "function" &&
      typeof m.getQueryCache === "function" && typeof m.cancelQueries === "function")
  } catch (error) { warn(error) }
  Promise.resolve(window.SteamClient?.Settings?.GetCurrentLanguage?.()).then(language => {
    if (!language) return
    polish = language === "polish"
    if (current) updateButton(current)
  }).catch(warn)
  sync()
  const timer = window.setInterval(sync, 450)
  return {
    name: "Guide Filters",
    icon: h("svg", { width: "1em", height: "1em", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2 },
      h("path", { d: "M12 6Q8 3 2 5V19Q8 17 12 20Q16 17 22 19V5Q16 3 12 6V20" })),
    content: h(Settings),
    onDismount() {
      window.clearInterval(timer)
      current?.dispose()
      modal?.handle?.Close?.()
      unpatch?.()
      client?.invalidateQueries({ predicate: query => /^popularguides_\d+$/.test(query.queryKey[0]) }).catch(warn)
    }
  }
}
