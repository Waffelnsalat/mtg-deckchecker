const MTG_DECKCHECKER_AMBIENT_CARD_POOL = [
  {
    name: "Rhystic Study",
    imageUrl: "https://cards.scryfall.io/normal/front/d/6/d6914dba-0d27-4055-ac34-b3ebf5802221.jpg?1600698439",
  },
  {
    name: "Smothering Tithe",
    imageUrl: "https://cards.scryfall.io/normal/front/8/6/861b5889-0183-4bee-afeb-a4b2aa700a8e.jpg?1689996018",
  },
  {
    name: "Birds of Paradise",
    imageUrl: "https://cards.scryfall.io/normal/front/3/d/3d69a3e0-6a2e-475a-964e-0affed1c017d.jpg?1722384747",
  },
  {
    name: "Cyclonic Rift",
    imageUrl: "https://cards.scryfall.io/normal/front/d/f/dfb7c4b9-f2f4-4d4e-baf2-86551c8150fe.jpg?1702429366",
  },
  {
    name: "Swords to Plowshares",
    imageUrl: "https://cards.scryfall.io/normal/front/6/8/68ec2aed-7662-48ae-ab25-04f74ece1e41.jpg?1775940857",
  },
  {
    name: "Demonic Tutor",
    imageUrl: "https://cards.scryfall.io/normal/front/a/2/a24b4cb6-cebb-428b-8654-74347a6a8d63.jpg?1763472867",
  },
  {
    name: "Lightning Greaves",
    imageUrl: "https://cards.scryfall.io/normal/front/0/8/08005be9-fbf4-43e6-a742-b1fb8196c4a5.jpg?1775942055",
  },
  {
    name: "Cultivate",
    imageUrl: "https://cards.scryfall.io/normal/front/f/1/f1cc00f9-ae7b-4f7b-95f2-bc5c00e4bd72.jpg?1775941453",
  },
  {
    name: "Counterspell",
    imageUrl: "https://cards.scryfall.io/normal/front/4/f/4f616706-ec97-4923-bb1e-11a69fbaa1f8.jpg?1751282477",
  },
  {
    name: "Atraxa, Praetors' Voice",
    imageUrl: "https://cards.scryfall.io/normal/front/d/0/d0d33d52-3d28-4635-b985-51e126289259.jpg?1599707796",
  },
  {
    name: "Sol Ring",
    imageUrl: "https://cards.scryfall.io/normal/front/8/7/870ec754-a76c-40ea-9b81-81b3dca1f62c.jpg?1775940518",
  },
  {
    name: "Command Tower",
    imageUrl: "https://cards.scryfall.io/normal/front/c/4/c46a217c-0ed2-4b3c-9a01-ee38d12d76f3.jpg?1775940525",
  },
  {
    name: "Arcane Signet",
    imageUrl: "https://cards.scryfall.io/normal/front/7/8/7811dd72-61b9-4067-ac20-cea153e625d2.jpg?1775940512",
  },
  {
    name: "Fierce Guardianship",
    imageUrl: "https://cards.scryfall.io/normal/front/f/7/f7f3dd95-bd14-4e0f-a388-444f9cf1b0dc.jpg?1767727540",
  },
  {
    name: "Esper Sentinel",
    imageUrl: "https://cards.scryfall.io/normal/front/f/3/f3537373-ef54-4578-9d05-6216420ee349.jpg?1626093502",
  },
  {
    name: "Dockside Extortionist",
    imageUrl: "https://cards.scryfall.io/normal/front/9/e/9e2e3efb-75cb-430f-b9f4-cb58f3aeb91b.jpg?1727093692",
  },
  {
    name: "The One Ring",
    imageUrl: "https://cards.scryfall.io/normal/front/d/5/d5806e68-1054-458e-866d-1f2470f682b2.jpg?1763472900",
  },
  {
    name: "Teferi's Protection",
    imageUrl: "https://cards.scryfall.io/normal/front/4/8/483fa1cb-1e35-44f2-a143-98c0f107f5ca.jpg?1745319936",
  },
  {
    name: "The Ur-Dragon",
    imageUrl: "https://cards.scryfall.io/normal/front/1/0/10d42b35-844f-4a64-9981-c6118d45e826.jpg?1689999317",
  },
  {
    name: "Mystic Remora",
    imageUrl: "https://cards.scryfall.io/normal/front/4/0/40140991-cffa-4b52-9a25-37e9a8aa9ddd.jpg?1675199366",
  },
];


window.MtgDeckcheckerThemeMedia = {
  create({
    elements,
    config,
    helpers,
  }) {
    const storageKey = config.themeStorageKey ?? "mtg-deckchecker-theme";
    const ambientCardPool = MTG_DECKCHECKER_AMBIENT_CARD_POOL;
    const normalizeCardKey = helpers.normalizeCardKey;
    let themeMediaQuery = null;

    function initialize() {
      themeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      applyTheme(getPreferredTheme());
      themeMediaQuery.addEventListener?.("change", syncSystemThemePreference);
      elements.toggle?.addEventListener("click", () => {
        const nextTheme = getActiveTheme() === "dark" ? "light" : "dark";
        window.localStorage.setItem(storageKey, nextTheme);
        applyTheme(nextTheme);
      });
    }

    function getCardByName(name) {
      const key = normalizeCardKey(name);
      if (!key) {
        return null;
      }

      return ambientCardPool.find((card) => normalizeCardKey(card.name) === key) ?? null;
    }

    function getStoredTheme() {
      const storedTheme = window.localStorage.getItem(storageKey);
      return storedTheme === "dark" || storedTheme === "light" ? storedTheme : null;
    }

    function getPreferredTheme() {
      const storedTheme = getStoredTheme();
      if (storedTheme) {
        return storedTheme;
      }

      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }

    function getActiveTheme() {
      return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    }

    function applyTheme(theme) {
      document.documentElement.dataset.theme = theme;

      if (elements.toggle) {
        const nextModeLabel = theme === "dark" ? "Light mode" : "Dark mode";
        elements.toggle.textContent = nextModeLabel;
        elements.toggle.setAttribute("aria-pressed", String(theme === "dark"));
        elements.toggle.setAttribute(
          "aria-label",
          `Switch to ${theme === "dark" ? "light" : "dark"} mode`,
        );
      }

    }

    function syncSystemThemePreference(event) {
      if (getStoredTheme() !== null) {
        return;
      }

      applyTheme(event.matches ? "dark" : "light");
    }


    return {
      getActiveTheme,
      getCardByName,
      initialize,
    };
  },
};
