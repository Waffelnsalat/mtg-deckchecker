import { ScryfallCard } from "../types";
import { CardRoleProfile, addRole } from "./profile";
import { getCardOracleText, hasCardType, isPermanentCard } from "./shared";
import { reviewedExceptions } from "./reviewedExceptions";
import { effectDetails } from "./effectDetails";

interface Evidence {
  add: Map<string, { weight: number; reason: string }>;
  exclude: Set<string>;
}

interface RuleContext {
  card: ScryfallCard;
  text: string;
  rules: string;
  typeChecks: string;
  keywords: Set<string>;
  exchange: boolean;
  result: Evidence;
  add: (roles: string, reason: string, weight?: number) => void;
  exclude: (roles: string) => void;
}

const cache = new WeakMap<ScryfallCard, Evidence>();

// Both detector layers must agree before computing quality, counts and scores.
function evidence(card: ScryfallCard): Evidence {
  const previous = cache.get(card);
  if (previous) return previous;
  const result: Evidence = { add: new Map(), exclude: new Set() };
  const add = (roles: string, reason: string, weight = 0.46) => {
    for (const role of roles.split(" ")) result.add.set(role, { weight, reason });
  };
  const exclude = (roles: string) => roles.split(" ").forEach(role => result.exclude.add(role));
  const text = getCardOracleText(card);
  const rules = text.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim();
  const typeChecks = rules.replace(/protection from [^.\n]+?(?= players | when | whenever |\.|$)/g, "").replace(/\b\w+'s\b/g, "");
  const keywords = new Set(card.keywords?.map(k => k.toLowerCase()));

  // A token's reminder ability is not mana for the caster if someone else gets it.
  const gift = /\bgift a treasure\b/.test(text);
  const otherTreasure = /\b(?:they|(?:target|each|an) opponent|its controller) creates? (?:a|two|three|x) (?:tapped )?treasure tokens?\b/.test(rules);
  const prohibited = /\byou (?:can't|cannot) sacrifice (?:artifacts?|treasure tokens?)\b/.test(rules);
  if (gift) add("politics", "The optional gift benefits an opponent.");
  if (gift || otherTreasure || prohibited) {
    const own = rules.replace(/\b(?:they|(?:target|each|an) opponent|its controller) creates? [^.]*?treasure tokens?/g, "");
    const otherMana = /\badd\b|\bcosts? [^.]*less to cast|additional land|land card[^.]*onto the battlefield/.test(own);
    if (!otherMana && (prohibited || !/create [^.]*treasure/.test(own))) {
      exclude("ramp stable_ramp burst_ramp mana_fixing");
    }
    if (!/\bsacrifice (?!treasure tokens?\b|artifacts?\b)/.test(own)) exclude("sacrifice_support");
    if (!prohibited && !/\bcreat(?:e|es)\b|\bpopulate\b|\btokens?\b/.test(own)) {
      exclude("tokens token_support");
      if (!/\bartifacts?\b/.test(own)) exclude("artifact_support");
    }
  }

  const landToHand = /search your library for [^.]*\b(?:land|plains|island|swamp|mountain|forest) card[^.]*into your hand/.test(text);
  const cycling = /\b(?:basic land|land|plains|island|swamp|mountain|forest)cycling\b/.test(text);
  const exchange = hasCardType(card, "Land") && /sacrifice this land: search your library for a (?:basic )?(?:land|plains|island|swamp|mountain|forest) card, put it onto the battlefield/.test(text);
  if (landToHand || cycling || exchange) {
    const independent = rules.replace(/sacrifice this land: search [^.]+/g, "");
    if (!/additional land|(?:land|plains|island|swamp|mountain|forest) cards?[^.]*onto the battlefield|put [^.]*lands?[^.]*onto the battlefield/.test(independent)) {
      exclude("land_acceleration");
      if (!/\badd\b|treasure|cost [^.]*less|untap (?:all|two)/.test(independent)) exclude("ramp");
    }
    if ((cycling || exchange) && !/\bsearch\b/.test(independent)) exclude("repeatable_tutor");
  }
  if (/\b(?:kicker|multikicker|discover)\b/.test(text) && !/\bless to (?:cast|activate)\b/.test(rules)) {
    exclude("cost_reduction");
    if (/\bdiscover (?:x|\d+)\b/.test(rules)) add("free_cast", "Discover permits casting the qualifying card without paying its mana cost.");
  }

  // Reduce power alone != lethal toughness reduction. Keep unrelated modes.
  const powerOnly = /\bgets? -(?:x|\d+)\/[+-]?0\b/.test(rules);
  const wipe = /\b(?:all (?:other )?|each )(?:nonartifact |nonblack |nonwhite |nonland )?creatures? gets? -(?:x|\d+)\/-(?:x|[1-9]\d*)\b/.test(rules);
  if (wipe) add("mass_removal removal", "A board-wide toughness penalty can kill multiple creatures.", 0.76);
  if (powerOnly && !/\bdestroy|exile|return|sacrific|deals? [^.]*damage|\/-(?:[1-9]|x)|\bfights?\b/.test(rules)) {
    exclude("targeted_removal mass_removal");
    if (!/\b(?:tap|discard|discards)\b/.test(rules)) exclude("removal");
  }
  if (/\bfor each [^.]*card in your graveyard\b/.test(rules) && !/\b(?:return|put [^.]*onto the battlefield|cast|play|shuffle)\b/.test(rules)) {
    exclude("mass_recursion");
    add("graveyard_support", "Counts cards in the graveyard rather than returning them.");
  }
  if (card.layout === "adventure" && !/\b(?:scry|surveil|discard|look at|reveal|mill|top|choose a card)\b/.test(rules)) {
    exclude("card_selection selection");
  }
  if (/\bwhenever you scry or surveil\b/.test(rules) && !/\b(?:scry|surveil) (?:x|\d+)|\bdraw\b/.test(rules)) {
    exclude("card_selection selection repeatable_advantage");
  }

  const context = { add, exclude, card, text, rules, keywords, result, exchange, typeChecks };
  checkMana(context);
  checkAccess(context);
  checkSearchAndRecovery(context);
  checkInteraction(context);
  checkProtectionAndCombat(context);
  checkSynergies(context);
  checkOther(context);
  for (const [tag, pattern, reason] of effectDetails) {
    if (pattern.test(rules)) add(tag, reason, 0.25);
  }
  if (/\bexile[sd]? [^.]*\b(?:top|library)\b|library, then exile (?:it|them) face down/.test(rules) &&
      /(?:you|the player who exiled it) may play (?:those cards|the chosen cards|it|that card)/.test(rules)) {
    add("impulse_access", "Grants access to cards exiled from a library.");
  }

  const review = card.oracle_id && reviewedExceptions[card.oracle_id];
  if (review) {
    if (review.add) add(review.add, review.reason);
    if (review.exclude) exclude(review.exclude);
  }
  cache.set(card, result);
  return result;
}

function checkMana({ add, exclude, card, rules, exchange }: RuleContext) {
  if (/\b(?:for each|number of|control (?:three|four|five|six|seven) or more) (?:basic )?(?:lands?|plains|islands?|mountains?|forests?|swamps?)\b/.test(rules)) {
    add("lands_matter", "Scales with the number of lands or a land subtype.");
  }
  if (/\{(?:[2-9]|\d{2}|1(?=\}\{[wubrg]))\}(?:\{[wubrg]\})*(?:, \{t\})?: (?:create|put|surveil|exile|target|another|creatures|this creature gets|empower)\b/.test(rules) && !/activate only once|exhaust|sacrifice this [^.:]*:/.test(rules)) {
    add("mana_sink", "Can invest mana repeatedly in an activated effect.", 0.35);
  }
  if (/\b(?:you may cast|you may play|cast (?:it|the copy)) [^.]{0,160}without paying (?:its|their|that card's) mana costs?/.test(rules)) {
    add("free_cast", "Can cast a qualifying spell without paying its mana cost.");
  }
  if (/\b(?:heartwood token|create a tapped (?:planet )?land token)\b/.test(rules) && !/\btreasure\b/.test(rules)) {
    exclude("burst_ramp");
    if (/\b(?:sacrifice this land|destroy target land you control)\b/.test(rules)) {
      exclude("ramp land_acceleration targeted_land_removal land_denial");
    } else if (rules.includes("land token")) {
      add("land_acceleration", "Creates a lasting land token without exchanging a land.");
    }
  }
  if (/\b(?:put|create) [^.]*\bland creature token\b/.test(rules)) {
    add("lands_matter land_acceleration", "Adds a land creature token to the battlefield.");
  }
  if (/\b(?:whenever you tap a (?:mountain|forest|island|swamp|plains) for mana|landfall|whenever a (?:forest|mountain) you control enters)\b/.test(rules)) {
    add("lands_matter", "Rewards land entries or a specific land type.", 0.4);
  }
  if (/\b(?:add (?:\w+ )?mana (?:of any one color|in any combination of colors)|choose a color\. add [^.]*of that color|add \{[wubrg]\} or \{[wubrg]\})/.test(rules) && !hasCardType(card, "Land")) {
    add("mana_fixing", "Can supply different colors, subject to any spending restrictions.", 0.4);
  }
  if (/add (?:two mana of any one color|one mana of any color\. until end of turn)|you lose 1 life and add|if you do, add \{b\}\{b\}|iv — add \{/.test(rules)) {
    add("burst_ramp ramp", "An ability or modal effect adds mana.", 0.55);
  }
  if (/\+\d+\]?: (?:add |untap up to two target lands)/.test(rules)) {
    add("stable_ramp ramp", "A positive loyalty ability provides mana or untaps lands.", 0.5);
  }
  if (/\b(?:return target land card from your graveyard to the battlefield|reveal a land card\. put that card onto the battlefield|discard a land card this way, put it from your graveyard onto the battlefield)/.test(rules)) {
    add("land_acceleration ramp", "An additional land enters directly from another zone.", 0.62);
  }
  if (/\bits controller may search their library for a basic land card[^.]*into their hand/.test(rules) && !/search your library/.test(rules)) {
    exclude("land_acceleration land_tutor mana_fixing tutor");
  }
  if (/\{1\}, \{t\}: add one mana of any color/.test(rules) && rules.match(/\badd\b/g)?.length === 1) {
    exclude("stable_ramp ramp");
  }
  if (hasCardType(card, "Land") && /\{t\}: add \{[wubrgc]\}\./.test(rules) && !/\b(?:additional land|treasure|search|create|for each|add \{.\}\{|onto the battlefield)\b/.test(rules) && rules.match(/\badd\b/g)?.length === 1) {
    exclude("burst_ramp ramp");
    if (rules.includes("this land becomes a copy of target creature")) add("animation_effect", "The land can become a creature copy.");
  }
  if (exchange && !/additional land|add \{.\}\{|treasure/.test(rules)) {
    exclude("ramp");
  }
  if (/\b(?:creature|permanent) (?:spell|card) [^.]*from your graveyard|from a graveyard onto the battlefield/.test(rules) &&
      !/costs? [^.]*less|add \{|treasure|additional land/.test(rules) && !/land card/.test(rules)) exclude("cost_reduction");
  if (/\bwithout paying (?:its|their) mana costs?\b/.test(rules) && !/costs? [^.]*less|add \{|treasure|additional land|spells from your hand/.test(rules) &&
      /countered this way|until you (?:exile|reveal)|top card of your library/.test(rules)) exclude("cost_reduction ramp");
  if (/mana of any type can be spent|add one mana of any color/.test(rules) && !hasCardType(card, "Land")) {
    add("mana_fixing", "Can pay colored costs under the stated restriction.", 0.36);
  }
  if (/pay \{0\} rather than pay the mana cost/.test(rules)) {
    add("free_cast", "Can cast a qualifying spell for zero mana.");
  }
  if (/random creature card|permanent card with mana value [^.]*from your hand|from a graveyard onto|creature card from among [^.]*onto the battlefield|that card without paying/.test(rules) &&
      !/less to (?:cast|activate)|cost \{|alternative cost|rather than pay|spells from your hand|land card|add \{|treasure|untap [^.]*land/.test(rules)) exclude("cost_reduction ramp");
  if (/pay (?:\d+|that much|three) life|pay life equal|as an additional cost [^.]*behold|squad \{/.test(rules)) {
    add("resource_payment", "Requires extra resources to activate a mode.", 0.22);
  }
  if (/\b(?:land cards? from your graveyard|lands from your graveyard|lands you control have hexproof|tap an island for mana|additional land on each|land card, put it into your graveyard)/.test(rules)) {
    add("lands_matter", "Uses land cards or grants lands a bonus.");
  }
  if (/sacrifice those lands at the beginning/.test(rules)) {
    add("burst_ramp ramp", "Temporary lands are sacrificed at the end step.");
    exclude("land_acceleration");
  }
  if (/\b(?:at the beginning of your first main phase, [^.]*add |add [^.]*for each |whenever a land you control enters, add |if that land is a mountain, add |tap a land creature for mana|add [^.]*for each charge counter)/.test(rules) && !hasCardType(card,"Land")) {
    add("ramp", "Generates extra mana under the stated condition.");
  }
  if (/\b(?:put (?:up to (?:x|three) )?land cards? from (?:your hand|among them)|put those land cards|put those cards) onto the battlefield/.test(rules) && /land card/.test(rules) && !exchange) {
    add("ramp", "Puts additional lands into play.");
  }
  if (/you may put a creature card [^.]*from your hand onto the battlefield|put a creature card from that player's graveyard|search your library for (?:a|an) [^.]*card, put it onto the battlefield/.test(rules) &&
      !/less to cast|add \{|spells you cast cost/.test(rules)) {
    exclude("cost_reduction");
    if (!/land card|plains|mountain|forest|island|swamp|treasure|powerstone|mana|untap [^.]*lands/.test(rules.replace(/mana value/g,""))) exclude("ramp");
  }
  if (/cost of the first equip ability/.test(rules)) {
    add("cost_reduction", "Reduces equip costs under a condition.");
  }
  if (/sacrifice [^.]*\. if you do, search your hand and\/or library/.test(rules)) {
    exclude("cost_reduction repeatable_tutor");
  }
  if (/target creature you control|equip abilities you activate/.test(rules) && /untap target creature you control|target this creature cost/.test(rules) && !/add |land card|untap [^.]*lands|treasure/.test(rules)) {
    exclude("ramp");
  }
  if (/landfall [^.]*exile cards from the top/.test(rules) || /quest counters on it, add/.test(rules)) {
    if (/quest counters on it, add/.test(rules)) add("ramp", "Produces conditional mana.");
    if (/you may play that card/.test(rules)) add("repeatable_advantage", "Can provide an extra card on each landfall.");
  }
  if (/tap an island for mana[^.]*add an additional|you cast this turn have undaunted|put a land card from among them onto the battlefield/.test(rules)) {
    add("ramp", "Can supply extra mana, a land or recurring discounts.");
  }
  if (/exhaust [^.]*return [^.]*graveyard to the battlefield/.test(rules) && !rules.includes("less to cast")) {
    exclude("cost_reduction");
  }
  if (/differently named lands/.test(rules)) {
    add("lands_matter", "Counts differently named lands.");
  }
  if (/exile a card from your hand:/.test(rules)) {
    add("resource_payment", "Exiling a hand card is an activation cost.", 0.24);
  }
  if (/reveal the top card [^.]*\. you may cast that card without paying/.test(rules) && !rules.includes("less to cast")) {
    exclude("cost_reduction");
  }
}

function checkAccess({ add, exclude, card, text, rules, exchange }: RuleContext) {
  if (/\bput (?:\w+ ){0,5}(?:creature|permanent|spacecraft) cards? [^.]*onto the battlefield\b/.test(rules) && !/from (?:your|a) graveyard/.test(rules)) {
    add("cheat_into_play", "Can put a qualifying card onto the battlefield without casting it.");
  }
  if (/\b(?:investigate|clue tokens?)\b/.test(rules) && !/\b(?:draw|draws|scry|surveil|look at the top)\b/.test(rules)) {
    add("delayed_draw", "Clues require a separate paid activation for a card.");
    exclude("draw card_draw direct_draw repeatable_draw selection");
    if (!/\bwhenever\b|\bat the beginning of\b|would create/.test(rules)) exclude("repeatable_advantage");
  }
  if (/\b(?:its controller draws|that player exiles [^.]*then draws)/.test(rules) && !/\b(?:you draw|draw a card|each player draws)\b/.test(rules)) {
    exclude("draw card_draw direct_draw");
  }
  if (/\bsacrifice this land: [^.]*draw\b/.test(rules) && !/\bwhenever\b/.test(rules)) {
    exclude("repeatable_advantage repeatable_draw");
  }
  if (/\b(?:exile this card from your graveyard:|return this card from your graveyard)/.test(rules) && !/\bwhenever\b|scry|surveil|look at the top|draw|discard|exile the top|empower/.test(rules)) {
    exclude("card_selection selection");
    if (rules.includes("exile this card from your graveyard:") || rules.includes("finality counter")) exclude("repeatable_advantage");
  }
  if (/\b(?:return|put) [^.]*card from (?:your|a) graveyard (?:to|onto)/.test(rules) &&
      !/\b(?:look at|reveal|top|surveil|scry|discard|choose a card|among them|recruit|draw|search)\b/.test(rules)) exclude("card_selection selection");
  if (card.layout !== "saga" && /\b(?:whenever|at the beginning of|tap three untapped|\{t\}|sacrifice an? (?:artifact|creature))[^.]{0,145}(?:draw that many cards|each draw two cards|draws a card|: (?:you )?draw a card)/.test(rules) &&
      !/opponent draws|sacrifice this|whenever you draw|whenever an opponent|choose one that hasn't/.test(rules)) {
    add("draw repeatable_draw", "A recurring ability draws cards.", 0.5);
  }
  if (/\b(?:each player draws|target player draws|and draws three cards|each player shuffles [^.]*then draws|you and target opponent each draw)\b/.test(rules)) {
    add("draw", "Can draw cards for you.");
  }
  if (/\b(?:draws? [^.]*then (?:discard|put [^.]*from your hand|exile a card from your hand)|you may discard a card\. if you do, draw)/.test(rules) && !/opponent discards/.test(rules)) {
    add("selection", "Trades hand contents for new cards.");
  }
  if (/\b(?:once during each of your turns|you may cast this card|you may play lands) [^.]*from your graveyard/.test(rules) && !/\b(?:draw|scry|surveil|look at|reveal|discard)\b/.test(rules)) {
    exclude("card_selection selection repeatable_draw");
  }
  if (rules.includes("choose one that hasn't been chosen")) {
    exclude("repeatable_advantage repeatable_draw repeatable_finisher");
  }
  if (card.layout === "adventure" && !/\b(?:draw|cast [^.]*from|look at the top)\b/i.test(card.card_faces?.[0].oracle_text ?? "")) {
    exclude("repeatable_advantage repeatable_draw");
  }
  if (/whenever you scry or surveil/.test(rules) && !/\b(?:scry|surveil) (?:x|\d+)/.test(rules)) {
    exclude("card_selection");
  }
  if (/from (?:your|a) graveyard (?:to|onto)|from outside the game or from your graveyard|artifact creature spell from your graveyard\.|in your graveyard has beam me up/.test(rules) &&
      !/search|surveil|scry|discard|top card|look at|among|reveal|choose a card|exile the top|recruit/.test(rules)) {
    exclude("card_selection selection");
    if (!/\bdraws?\b/.test(rules)) exclude("repeatable_draw");
  }
  if (/\b(?:target (?:player|opponent) reveals their hand|look at that player's hand)/.test(rules)) {
    add("hand_info", "Reveals an opposing hand.");
  }
  if (/\b(?:they draw seven cards|its controller draws a card)\b/.test(rules) && !/you draw/.test(rules)) {
    exclude("card_draw direct_draw draw repeatable_draw repeatable_advantage");
  }
  if (/\b(?:you may look at the top card of your library any time|play with the top card of your library revealed|play lands from the top of your library)\b/.test(rules)) {
    add("topdeck_info", "Access to the top of your library.");
  }
  if (/\bwhen [^.]*?(?:enters|dies), [^.]*\bdraw\b/.test(rules) && !/\b(?:whenever|at the beginning of)\b[^.]*draw|: draw/.test(rules) && rules.match(/\bdraw\b/g)?.length === 1) {
    exclude("repeatable_draw");
  }
  if (/top card of your library [^.]*any time/.test(rules)) {
    add("topdeck_info", "Can inspect the top card.");
  }
  if (/shuffle and put that card on top|from your hand on top of your library/.test(rules)) {
    add("topdeck_control", "Sets up the next draw.");
  }
  if (/\b(?:target player draws two cards and loses|and draws three cards)\b/.test(rules)) {
    add("direct_draw", "Can draw multiple cards immediately.");
  }
  if (/\b(?:draws? [^.]*then discards?|discard [^.]*\. if you do, draw|draw a card\. (?:then )?(?:you may )?discard)/.test(rules)) {
    add("selection", "Draws and discards to filter a hand.");
  }
  if (/\b(?:whenever you sacrifice a creature, draw|whenever you gain life, you may pay [^.]*\. if you do, draw|each player draws a card|whenever [^.]*historic [^.]*draw|you and target opponent each draw)/.test(rules) && card.layout !== "saga" && isPermanentCard(card)) {
    add("draw repeatable_draw", "Repeatable trigger or activation draws cards.");
  }
  if (/\b(?:sacrifice this land|sacrifice this enchantment|exile this card from your graveyard): (?:draw|you draw|mill)/.test(rules) && !/whenever [^.]*draw/.test(rules)) {
    exclude("repeatable_advantage repeatable_draw");
  }
  if (/\b(?:you may look at|when [^.]*enters)[^.]*mill [^.]*\. (?:then |when you do, )?return [^.]*land card/.test(rules) && !rules.includes("whenever")) {
    exclude("repeatable_advantage");
  }
  if (/from outside the game/.test(rules)) {
    add("outside_game", "Outside-game access is unavailable under normal Commander rules.", 0.12);
  }
  if (/if you would draw a card, [^.]*instead choose/.test(rules)) {
    exclude("card_draw draw tutor restricted_tutor");
  }
  if (/\b(?:reveal a land card\. put that card onto|put a random creature card|put a land card from among|put any number of land cards from among)/.test(rules) && !rules.includes("draw")) {
    exclude("card_draw draw");
    if (/random creature/.test(rules)) exclude("card_selection selection");
  }
  if (/\b(?:its owner|owner) shuffles [^.]*and draws|\bsacrifice this creature\.?$/.test(rules) && !/whenever [^.]*enters/.test(rules)) {
    exclude("repeatable_advantage repeatable_draw");
  }
  if (/exile this card from your graveyard: (?:you )?draw|whenever a creature that fought this way dies|when [^.]*dies, exile the top card/.test(rules) && !/whenever [^.]*enters/.test(rules)) {
    exclude("repeatable_advantage repeatable_draw");
  }
  if (/when [^.]*enters, [^.]*\. if you do, draw/.test(rules) && !/whenever [^.]*draw/.test(rules)) {
    exclude("repeatable_draw");
  }
  if (/\b(?:each opponent|that player) discards?/.test(rules) && !/\byou (?:may )?discard|then discard|surveil|scry|look at the top/.test(rules)) {
    exclude("selection");
  }
  if (/\b(?:you may discard [^.]*\. if you do, draw|draw [^.]*\. then discard|discard a card\. draw|draw a card, then [^.]*discard)/.test(rules)) {
    add("selection", "Filters the hand by drawing and discarding.");
  }
  if (/\b(?:you may play a permanent card you own from outside|may play lands from your graveyard)/.test(rules) && !rules.includes("draw")) {
    exclude("repeatable_draw");
  }
  if (/\b(?:lore counter|saga)\b/.test(text) && card.layout === "saga" && !/whenever [^.]*draw|i, ii|ii, iii|iii, iv/.test(rules) &&
      (rules.match(/\bdraw\b/g)?.length ?? 0) < 2) exclude("repeatable_advantage repeatable_draw");
  if (/^when [^.]*enters, [^.]*mill [^.]*\. you may put/.test(rules) && !/whenever|upkeep/.test(rules)) {
    exclude("repeatable_advantage");
  }
  if (/tap (?:seven|three) untapped [^.]*: search your library for a spacecraft card/.test(rules)) {
    add("cheat_into_play repeatable_tutor", "Searches directly into play using untapped creatures.");
  }
  if (/the number of cards in your hand/.test(rules)) {
    add("hand_size", "Scales with hand size.");
  }
  if (/reveal [^.]*until you reveal a creature card/.test(rules) && !/\bdraw\b/.test(rules)) {
    exclude("card_draw draw");
  }
  if (/exile target [^.]*you control\. reveal cards/.test(rules)) {
    exclude("repeatable_advantage");
  }
  if (/creature card from your graveyard on top of your library/.test(rules)) {
    add("topdeck_control", "Sets up a specific card on top.");
  }
  if (/you may cast this card from exile|return one or two target [^.]*from your graveyard/.test(rules) && !/top |discard|surveil|scry/.test(rules)) {
    exclude("card_selection");
  }
  if (/\b(?:each player reveals [^.]*then draws|you may play lands and cast creature spells from the top|enters and at the beginning of your upkeep, exile the top)/.test(rules)) {
    add("repeatable_advantage", "Recurring access to new cards.");
  }
  if (/\b(?:each player reveals [^.]*then draws)/.test(rules)) {
    add("draw repeatable_draw", "Repeatedly lets the table draw cards.");
    exclude("selection");
  }
  if (/\b(?:at the beginning of your upkeep, surveil|whenever equipped creature attacks, surveil)/.test(rules) && !/\bdraw\b/.test(rules)) {
    exclude("repeatable_advantage");
  }
  if (/\b(?:if you do, discard two cards|discard [^.]*from your hand\. if you do, draw)/.test(rules)) {
    add("selection", "Exchanges cards in hand.");
  }
  if (/\b(?:sacrifice this creature|sacrifice this artifact|exhaust [^.]*return|you may cast this card from exile)/.test(rules) && !/whenever [^.]*draw|upkeep[^.]*draw/.test(rules)) {
    exclude("repeatable_advantage");
  }
  if (/target opponent reveals their hand|they discard that card/.test(rules) && !/you discard|scry|surveil|look at the top/.test(rules)) {
    exclude("card_selection");
  }
  if (/\byou may put a [^.]*creature card from among them onto the battlefield/.test(rules) && !/\b(?:draw|search)\b/.test(rules)) {
    exclude("draw repeatable_tutor");
  }
  if (/when [^.]*enter, [^.]*\. if you do, draw/.test(rules) && !/whenever [^.]*draw/.test(rules)) {
    exclude("repeatable_draw");
  }
  if (/exile them face down[^.]*\. for as long as they remain exiled, you may play them/.test(rules)) {
    exclude("face_down_support direct_draw card_draw");
    add("impulse_access", "Temporary or conditional access to exiled cards.");
  }
  if (/reveal a creature or planeswalker card\. put that card onto/.test(rules) && !rules.includes("draw")) {
    exclude("card_draw draw");
  }
  if (/reveal a creature card\. put that card onto/.test(rules) && !/choose|look at|scry|surveil/.test(rules)) {
    exclude("selection");
  }
  if (/you put that card onto the battlefield under your control/.test(rules)) {
    add("cheat_into_play", "Puts the revealed permanent directly into play.");
  }
  if (/0: draw a card\.|enters with two charge counters[^.]*\..*choose one .*draw a card/.test(rules)) {
    add("repeatable_draw", "A draw mode can be activated multiple times.");
  }
  if (/instant or sorcery card with mana value [^.]*from your graveyard/.test(rules) && rules.includes("copy the exiled card")) {
    exclude("card_selection");
    add("copy_support graveyard_support", "Copies a spell exiled from the graveyard.");
  }
  if (/when it dies this turn, return that card/.test(rules) && !rules.includes("whenever")) {
    exclude("repeatable_advantage");
  }
  if (/look at the top x cards [^.]*\. put one of them into your hand/.test(rules)) {
    add("selection", "Selects a card from the top of the library.");
  }
  if (/exile a card from your hand\. if you do, draw/.test(rules)) {
    add("selection", "Trades a card for another.");
  }
  if (/search your library for a basic land card or a desert card/.test(rules)) {
    exclude("cheat_into_play cost_reduction");
  }
  if (/that player may draw a card\. if they do, they can't attack/.test(rules)) {
    add("draw", "Can exchange your attack for a card.");
    exclude("repeatable_finisher");
  }
}

function checkSearchAndRecovery({ add, exclude, card, rules }: RuleContext) {
  if (/\bbeam me up\b/.test(rules)) {
    add("beam_me_up self_bounce", "Beam me up returns your creature as a casting cost.", 0.28);
    if (!rules.includes("has beam me up")) add("self_replay", "Beam me up lets this spell be cast again.", 0.34);
  }
  if (/\b(?:flashback(?: \{|—)|you may cast this card from your graveyard)/.test(rules)) {
    add("self_replay graveyard_support", "Recasts itself, not other graveyard cards.", 0.36);
  }
  if (/\b(?:cards? (?:in|leave|leaves) (?:your|a) graveyard|exile this card from your graveyard|copy of [^.]*card in [^.]*graveyard|exile [^.]*from your graveyard:)\b/.test(rules)) {
    add("graveyard_support", "Uses the graveyard as a resource or checks its contents.");
  }
  if (/\b(?:sacrifice this land|sacrifice this artifact|sacrifice this creature): [^.]*search your library/.test(rules) &&
      rules.match(/\bsearch\b/g)?.length === 1) exclude("repeatable_tutor");
  if (/\b(?:assimilate [^.]*from (?:a|an opponent's) graveyard)/.test(rules)) {
    add("battlefield_recursion recursion theft_support", "Assimilation can return an opposing graveyard card under your control.");
  }
  if (/\b(?:copy (?:that card|those cards)|exile [^.]*from your graveyard:|number of [^.]*in your graveyard|graveyard with seven)/.test(rules) && rules.includes("graveyard")) {
    add("graveyard_support", "Uses graveyard contents as a resource.");
  }
  if (/\b(?:return that card to the battlefield|return all (?:other )?[^.]*cards from your graveyard to the battlefield)/.test(rules) &&
      /\b(?:dies|sacrifice another|from your graveyard)\b/.test(rules) && !/exile [^.]*return/.test(rules)) {
    add("battlefield_recursion recursion", "Returns a permanent after death or sacrifice.", 0.58);
    if (rules.includes("next end step")) add("timing_delay", "The return waits until the end step.", 0.2);
  }
  if (/\b(?:reveal cards from the top of [^.]*until|exile cards from the top of [^.]*until)\b/.test(rules) && !/\bsearch\b/.test(rules)) {
    exclude("repeatable_tutor");
    if (!/put (?:one|two) of|put all cards revealed|you may play that card|choose [^.]*among|draw|surveil|look at|discover|cascade/.test(rules)) exclude("card_selection selection");
    if (/put (?:it|that card) onto the battlefield/.test(rules) && !/reveal (?:a |two )?land/.test(rules)) add("cheat_into_play", "Puts the first matching nonland card into play.");
  }
  if (/search your library for (?:a |an )?(?:whale|spacecraft|nephilim) card/.test(rules)) {
    exclude("direct_tutor");
    add("restricted_tutor", "The search is limited to a subtype.");
  }
  if (/creatures? (?:you control )?die[s]?, return that card to the battlefield/.test(rules)) {
    add("recursion battlefield_recursion", "Returns a dying creature.");
  }
  if (/each player shuffles [^.]*graveyard [^.]*into their library/.test(rules)) {
    add("library_recursion graveyard_hate", "Shuffles graveyards into libraries.");
  }
  if (/return (?:a|target) land card from your graveyard to your hand/.test(rules)) {
    add("hand_recursion recursion", "Recovers a land from the graveyard.");
  }
  if (/controller may search their library/.test(rules) && !rules.includes("search your library")) {
    exclude("tutor land_tutor");
  }
  if (/halflingcycling/.test(rules)) {
    add("restricted_tutor", "Typecycling searches for a specific creature type.");
  }
  if (/creature (?:or planeswalker )?card [^.]*from (?:your|a) graveyard onto the battlefield/.test(rules) || /from a graveyard onto the battlefield/.test(rules)) {
    add("recursion", "Recovers a permanent from a graveyard.");
  }
  if (/from your graveyard on the bottom of your library/.test(rules)) {
    add("library_recursion", "Recycles the card into your library.", 0.25);
  }
  if (/cards in graveyards\. the owners of those cards shuffle them/.test(rules)) {
    add("library_recursion graveyard_hate", "Can recycle your cards or disrupt an opponent's graveyard.");
  }
  if (/from your hand or graveyard onto the battlefield/.test(rules)) {
    add("battlefield_recursion", "May return a permanent from the graveyard.");
  }
  if (/from your graveyard\.|from your graveyard,/.test(rules) && /cards named [^.]*from your graveyard|exile a card from your graveyard/.test(rules)) {
    add("graveyard_support", "Uses cards in your graveyard.");
  }
  if (/cards in your graveyard/.test(rules) && !/return|put [^.]*onto the battlefield|shuffle/.test(rules)) {
    exclude("mass_recursion");
  }
  if (/put a land card from among them onto the battlefield [^.]*rest into your graveyard|graveyard from their library this turn/.test(rules)) {
    add("mill_support", "Rewards or moves cards from library to graveyard.");
  }
  if (/mill [^.]*\. put all permanent cards from among them into your hand|each opponent secretly chooses a number/.test(rules) && !rules.includes("search")) {
    exclude("repeatable_tutor");
  }
  if (/return each creature card you own exiled with it/.test(rules)) {
    add("exile_recovery", "Returns multiple creatures from exile, not a graveyard.");
  }
  if (/sacrifice [^.:]+: [^.]*search your library/.test(rules) && !/\{t\}: search your library/.test(rules)) {
    exclude("repeatable_tutor");
  }
}

function checkInteraction({ add, exclude, card, rules }: RuleContext) {
  if (/\b(?:put (?:a|two|three|x) stun counters? on|(?:un)?tap (?:up to |another |all |one or |two |other )*(?:target |attacking |enchanted |that |those |it\b))/.test(rules)) {
    add("tap_untap", "Changes the tapped state of permanents.", 0.35);
  }
  if (/\b(?:up to one target card from an opponent's graveyard|assimilate [^.]*from an opponent's graveyard|creature an opponent controls would die, exile it instead)/.test(rules)) {
    add("graveyard_hate", "Denies the opponent access to graveyard cards.");
  }
  if (/\b(?:deals? [^.]*damage to target opponent|target opponent loses \d+ life)\b/.test(rules) && !/\b(?:destroy|exile|any target|target creature|target permanent|sacrifices)\b/.test(rules)) {
    exclude("targeted_removal removal");
  }
  if (/\b(?:each opponent|each player|target opponent|target player) sacrifices (?:a |an |the |two )(?:nontoken )?(?:creatures?|artifact|enchantment|permanent|planeswalker)\b/.test(rules)) {
    add("edict_removal removal", "Forces a sacrifice without targeting the permanent.", 0.74);
    if (!/destroy target|exile target (?!player|opponent)|target creature gets? -\d+\/-[1-9]|damage to target creature/.test(rules)) exclude("targeted_removal");
    if (!/each player sacrifices|\bsacrifice (?:a|an|another)\b/.test(rules)) exclude("sacrifice_support");
  }
  if (/\b(?:destroy all creatures that aren't|exile (?:up to one )?target (?:creature )?card [^.]*from (?:your|an opponent's) graveyard)/.test(rules) && !/destroy target|exile target creature\./.test(rules)) {
    exclude("targeted_removal");
  }
  if (/\b(?:deals twice x damage to target creature|target nonland permanent puts it on their choice|shuffles that creature into their library)/.test(rules)) {
    add("removal targeted_removal", "Removes or damages a specific permanent.", 0.66);
  }
  if (/\bdeals [^.]*damage to each opponent and each creature your opponents control/.test(rules)) {
    add("mass_removal removal", "Damages opposing creatures across the battlefield.", 0.4);
  }
  if (/return (?:another |up to one other )?target [^.]*you control to its owner's hand/.test(rules) && !/opponent controls/.test(rules)) {
    exclude("removal tempo_removal");
  }
  if (/\b(?:untap all (?:creatures|lands)|untap x target|tap up to one target creature|whenever you cast [^.]*untap)\b/.test(rules)) {
    add("tap_untap", "A tap or untap effect changes availability.");
  }
  if (/\b(?:target opponent|that player) exiles that card/.test(rules) && rules.includes("hand")) {
    add("hand_attack", "Exiles a card from hand.");
  }
  if (/\b(?:that player reveals their hand|target opponent reveals their hand)\b/.test(rules) && /discard|exile a/.test(rules)) {
    add("hand_attack hand_info", "Inspects and disrupts an opposing hand.");
  }
  if (/doesn't untap during your untap step/.test(rules)) {
    add("tempo_liability", "Does not untap normally.", 0.24);
  }
  if (/\b(?:tap two other target|tap one or two target|untap it\.)/.test(rules)) {
    add("tempo_support", "Affects combat readiness.");
  }
  if (/\b(?:whenever [^.]*enters, untap|lands you control enter untapped|tap up to one target)/.test(rules)) {
    add("tap_untap", "Enables tapping or untapping.");
  }
  if (/each opponent exiles a card from their graveyard|exile target opponent's graveyard|assimilate [^.]*from that player's graveyard/.test(rules)) {
    add("graveyard_hate", "Removes cards from opposing graveyards.");
  }
  if (/\b(?:its owner shuffles it into their library|put x -1\/-1 counters on up to one target creature)/.test(rules)) {
    add("targeted_removal removal", "Can remove the chosen permanent.");
  }
  if (/\b(?:target creature or spacecraft's owner puts it|target nonland permanent puts it|put (?:it|the card) on (?:the )?bottom)/.test(rules) && /their library|its owner/.test(rules) && !/from the top|look at/.test(rules)) {
    add("tempo_removal", "Returns an opposing permanent to its owner's library.");
  }
  if (/\b(?:exile this card from your graveyard: return|exile target creature card [^.]*from your graveyard)/.test(rules) && !/destroy|damage to target creature/.test(rules)) {
    exclude("removal targeted_removal");
  }
  if (/an opponent controls would die, exile it instead|don't cause abilities to trigger|your opponents can't win|players can't gain life/.test(rules)) {
    add("hate_piece", "Restricts opposing triggers, graveyards or resources.");
  }
  if (/target opponent[^.]*loses|damage to target opponent/.test(rules) && !/any target|target creature|target permanent|destroy |exile target/.test(rules)) {
    exclude("targeted_removal");
  }
  if (/\b(?:you may pay \{0\}|this spell costs)/.test(rules) && /you can't cast this spell unless/.test(rules)) {
    exclude("hate_piece stax_piece");
  }
  if (/spells you control have split second/.test(rules)) {
    exclude("hate_piece stax_piece");
  }
  if (/target opponent's hand[^.]*\. you may exile/.test(rules)) {
    add("hand_attack", "Exiles a card from an opponent's hand.");
  }
  if (/target player draws two cards, then discards two cards/.test(rules)) {
    exclude("hand_attack");
  }
  if (/gain control of up to one target artifact that player controls/.test(rules) && !/until end of turn/.test(rules)) {
    exclude("tempo_removal");
    add("targeted_removal", "Takes control of a specific permanent without a time limit.");
  }
  if (/target creature or spacecraft's owner puts|target nonland permanent puts it on their choice|choose target nonland permanent\. its owner may put/.test(rules)) {
    exclude("targeted_removal");
    add("library_removal", "Tucks a target into its owner's library; scored once as tempo removal.", 0.3);
  }
  if (/each opponent sacrifices [^.]*of their choice/.test(rules) && !/damage to target|destroy target/.test(rules)) {
    exclude("targeted_removal");
  }
  if (/\ball other creatures get -1\/-1/.test(rules) && !/target creature/.test(rules)) {
    exclude("targeted_removal");
  }
  if (/destroy that creature|destroy target creature with flying|target creature with flying|destroy up to one other target|damage to up to one target creature|damage to any target\. if a dragon|destroy target [^.]* or /.test(rules)) {
    add("removal", "Can remove an opposing permanent.");
  }
  if (/\b(?:tap up to that many target creatures|put a stun counter on each of them)/.test(rules)) {
    add("tempo_removal", "Taps and stuns opposing creatures.");
  }
  if (/\b(?:target player draws two cards|whenever you draw your second card)/.test(rules) && /then discards two/.test(rules)) {
    exclude("hand_attack");
  }
  if (/deals \d+ damage to target creature|exile target creature or planeswalker(?! you control)|target creature an opponent controls gets -\d+\/-[1-9]|destroy target nonartifact creature/.test(rules)) {
    add("removal", "Can remove an opposing creature.");
  }
  if (/exile all but the bottom card of each opponent's library/.test(rules)) {
    add("library_denial finisher", "Leaves opponents with only one card in each library.");
  }
  if (/activates an ability of a source with the chosen name|a spell cast this way costs [^.]*more to cast/.test(rules)) {
    add("hate_piece", "Penalizes certain spells or abilities.");
  }
  if (/enters tapped and attacking/.test(rules) && !/enters tapped\./.test(rules)) {
    exclude("tempo_liability");
  }
  if (/artifacts and creatures phase out/.test(rules) && rules.includes("can't phase in")) {
    add("mass_removal", "Temporarily locks the phased permanents out.", 0.4);
    exclude("targeted_removal");
  }
  if (/assimilate target nonartifact creature an opponent controls/.test(rules) && rules.includes("owner's control")) {
    add("tempo_removal", "Takes a creature until it returns to its owner.");
  }
}

function checkProtectionAndCombat({ add, exclude, card, rules, keywords, result }: RuleContext) {
  if (/\b(?:this creature|this land) can't be blocked|\b(?:this creature|it) (?:has|gains) (?:flying|menace)\b/.test(rules)) {
    add("evasion", "Can evade blockers under the stated conditions.", 0.38);
  }
  if (/\b(?:target|equipped|other) [^.]*\b(?:indestructible|hexproof|ward)\b/.test(rules) &&
      !/(?:^|[.,] )(?:(?:this creature|it) has )?(?:indestructible|hexproof|ward)\b/.test(rules)) exclude("self_protection");
  if (/\b(?:creatures can't attack you|target creature can't block|goad (?:up to |target)|this token can't block)/.test(rules) &&
      !/this creature can't (?:attack|block)/.test(rules)) exclude("combat_liability");
  if (/\b(?:this creature|he|she|it) gains? (?:flying|menace)|can't be blocked by creatures with power/.test(rules)) {
    add("evasion", "Has conditional access to evasion.");
  }
  if (/\b(?:each (?:other )?creature you control|target creature you control|target creature) [^.]*\b(?:has|have|gains?) (?:hexproof|indestructible)|\byou control have (?:hexproof|indestructible)/.test(rules) &&
      !/^(?:hexproof|indestructible)|, (?:hexproof|indestructible)|this creature (?:has|gains)/.test(rules)) exclude("self_protection");
  if (/\b(?:put (?:a|two) \+1\/\+1 counters? on (?:each creature|target creature|up to one target creature)|gets? \+\d+\/\+\d+ and has (?:vigilance|haste)|gains? (?:trample|vigilance|double strike) until end of turn)\b/.test(rules)) {
    add("combat_support", "Can improve combat stats or abilities.", 0.32);
  }
  if (/\bexile [^.]{0,100}target [^.]*you control[.,] [^.]{0,65}return (?:it|them|that card|those cards) to the battlefield/.test(rules)) {
    add("flicker", "Exiles your permanent and returns it to the battlefield.", 0.62);
    if (!/target lands you control|when [^.]*enters|landfall/.test(rules)) add("rescue_protection", "Can move your permanent out of harm's way.", 0.36);
  }
  if (/\b(?:sacrifice it|exile (?:those tokens|that token|it)) at the beginning of the next (?:end step|end of combat)/.test(rules) &&
      /creature|token/.test(rules)) add("temporary_body", "The created body is removed at a scheduled time.", 0.24);
  if (/as though it had flash/.test(rules)) {
    add("flash_support", "Changes casting timing, not the event itself.");
  }
  if (/target creature[^.]*\. (?:it|that creature) gains [^.]*hexproof/.test(rules) || /target creature[^.]*\. if [^.]*that creature gains [^.]*hexproof/.test(rules)) {
    add("targeted_protection protection", "Grants protection to a chosen target.");
    if (!/^(?:hexproof|indestructible)|ward \{/.test(rules)) exclude("self_protection");
  }
  if (/this spacecraft and creatures you control have hexproof/.test(rules)) {
    result.exclude.delete("self_protection");
  }
  if (/\b(?:creatures|artifacts) you control gain (?:protection|hexproof)/.test(rules) && !isPermanentCard(card)) {
    exclude("self_protection");
  }
  if (/\b(?:lands you control have hexproof|other creatures you control with counters on them have hexproof|spacecraft you control have hexproof)/.test(rules)) {
    add(rules.includes("lands you control") ? "land_protection" : "broad_protection protection", "Grants hexproof to a subset of permanents.");
  }
  if (/\bphases? out\b/.test(rules)) {
    add("phase_support", "Temporarily phases permanents out.");
  }
  if (/can't be blocked(?: this turn| if you control|\.)/.test(rules) && !/target creature|equipped creature/.test(rules)) {
    add("evasion", "Can avoid being blocked.");
  }
  if (/\b(?:copy of|token with) [^.]*\b(?:indestructible|hexproof)\b/.test(rules) && !/^(?:hexproof|indestructible)/.test(rules)) {
    exclude("self_protection");
  }
  if (/other [a-z]+s you control get \+|squirrels you control get|gets \+\d+\/\+0 and (?:has|gains)|target permanent you control gains deathtouch|another creature you control gets/.test(rules)) {
    add("combat_support", "Improves combat stats or keywords.");
  }
  if (/target creature gains|it gains/.test(rules) && /it gains [^.]*indestructible/.test(rules)) {
    add("targeted_protection protection", "Grants indestructible to the target.");
    if (!/^(?:indestructible|ward|hexproof)/.test(rules)) exclude("self_protection");
  }
  if (/\b(?:with flying as long as|has flying as long as)/.test(rules)) {
    add("evasion", "Gains conditional flying.");
  }
  if (/\b(?:exile those tokens|sacrifice this token|exile that token at end of combat)/.test(rules) && /create [^.]*token/.test(rules) && !/treasure|food|clue/.test(rules)) {
    add("temporary_body", "Created tokens have a built-in expiration condition.", 0.24);
    if (!/destroy|exile target|damage to/.test(rules)) exclude("targeted_removal removal");
  }
  if (/\b(?:you may return this enchantment|return a land you control) to its owner's hand/.test(rules)) {
    add("self_bounce", "Returns your own permanent to hand.", 0.26);
  }
  if (/\b(?:until end of turn|you control) [^.]*phase out|it and up to one target creature you control phase out/.test(rules)) {
    add("protection", "Phases your permanent out of danger.");
  }
  if (/you may end the combat phase|artifacts you control gain hexproof|artifacts and creatures you control have ward/.test(rules)) {
    add("protection", "Can protect a player or a group of permanents.");
  }
  if (/exiles cards from the top of their library until they exile a nonland card/.test(rules) && rules.includes("without paying")) {
    exclude("temporary_body cost_reduction ramp card_selection selection");
  }
  if (/\b(?:this creature's base power and toughness become|power is equal to the number of creatures|hone counter|gets \+1\/\+1 until end of turn and deals)/.test(rules)) {
    add("combat_support", "Changes the power or toughness of a combatant.");
  }
  if (/each chosen creature to your hand/.test(rules)) {
    add("self_bounce rescue_protection", "Can return your creatures to hand to save them.");
  }
  if (/return the exiled card to the battlefield/.test(rules) && card.layout === "saga") {
    add("flicker", "Returns the permanent exiled by an earlier chapter.");
  }
  if (/when [^.]*enters, exile [^.]*permanent you control\. return that card/.test(rules)) {
    add("rescue_protection", "Temporarily shelters a permanent.", 0.28);
  }
  if (/\b(?:you don't lose the game|no more than one creature can attack|they control can't attack [^.]*you control|aren't put into their owners' graveyards for having 0 loyalty)/.test(rules)) {
    add("protection", "Protects the player or their planeswalkers against a specified threat.", 0.38);
  }
  if (/\b(?:they control can't attack [^.]*you control|can't attack you during|token is goaded|goad it|reselect which player)/.test(rules)) {
    exclude("combat_liability");
  }
  if (/doesn't|can't/.test(rules) && /can't be the target of abilities from/.test(rules)) {
    add("self_protection", "The creature has restricted targeting protection.");
  }
  if (/at the beginning of the end step, sacrifice this creature|that creature gains haste\. at the beginning of the next end step, put it/.test(rules)) {
    add("temporary_body", "Leaves the battlefield at the next end step.", 0.26);
  }
  if (/\b(?:exile enchanted creature|sacrifice a nonland permanent|put all permanent cards exiled this way)/.test(rules) && !/sacrifice this creature|exile this creature/.test(rules)) {
    exclude("temporary_body");
  }
  if (/choose target creature you own|you may end the combat phase|when enchanted creature dies, return that card/.test(rules)) {
    add("protection", "Can preserve your board.");
  }
  if (/whenever a creature you control becomes blocked[^.]*remove it from combat/.test(rules)) {
    add("rescue_protection", "Can rescue a blocked creature.");
  }
  if (/can't attack or block\.|as long as it's not attacking or blocking/.test(rules) && !/other creatures you control get/.test(rules)) {
    exclude("combat_support");
  }
  if (/prevent all damage that would be dealt to [^.]* by creatures/.test(rules) && !/target|you |player/.test(rules)) {
    add("self_protection", "Protected from creature damage.");
  }
  if (/another creature you control [^.]*would be destroyed, instead remove/.test(rules)) {
    add("broad_protection protection", "Replaces destruction for qualifying creatures.");
    if (!/gain [^.]*life/.test(rules)) exclude("lifegain");
  }
  if (/choose target opponent[^.]*\. [^.]*they gain protection from everything/.test(rules)) {
    exclude("self_protection lifegain");
    add("politics", "Protects another player, not the caster.");
  }
  if (/that's a copy of this creature/.test(rules) && card.power === "0" && rules.includes("can't block")) {
    exclude("combat_support");
  }
}

function checkSynergies({ add, exclude, card, text, rules, keywords, result, typeChecks }: RuleContext) {
  if (keywords.has("station") || /\bstation (?:\(|\d+\+)/.test(text)) {
    add("station", "Tap another creature to charge this permanent.", 0.25);
    if (/\d+\+ \| [^.]*\bflying\b/.test(rules)) {
      add("evasion", "Flying is available at the station threshold.", 0.32);
      if (hasCardType(card, "Spacecraft")) add("animation_effect", "Becomes a creature at the indicated charge threshold.", 0.36);
    }
  }
  if (/\bstoried\b|\bhistoric (?:permanent|spell)/.test(rules)) {
    add("artifact_support legendary_support", "Artifacts and legendary permanents help satisfy the condition.", 0.34);
  }
  if (/\b(?:artifact creatures?|artifact tokens?|artifact and\/or creature card|heartwood token)\b/.test(rules.replace(/nonartifact creatures?/g,"")) &&
      !/can't be blocked by artifact|(?:destroy|exile|damage to) (?:all|target|each) artifact/.test(rules)) {
    add("artifact_support", "Creates, counts or uses artifacts.", 0.4);
  }
  if (/\baffinity for (?!artifacts?\b)/.test(rules) && !/\bartifacts?\b/.test(rules)) {
    exclude("artifact_support");
  }
  if (/\b(?:target|another|a|each|other|an) legendary (?:\w+ )?(?:permanent|creature|card|spell|enchantment)\b/.test(rules)) {
    add("legendary_support", "Checks the legendary supertype.");
  }
  if (/\b(?:whenever you cast (?:your first |a |another )?noncreature spell|noncreature spells you cast|instant and sorcery spells you cast)\b/.test(rules)) {
    add("spellslinger", "Benefits from casting noncreature spells.");
  }
  if (/\b(?:if you control|you control another|behold|sacrifice another|target|another|equip|for each|only to cast|search your library for|if (?:it|that creature) is) (?:a |an |another |nontoken |legendary )?(?:dwarf|goblin|orc|human|wolf|bear|elf|angel|halfling|wizard|warrior|officer|dragon|whale|sphinx|klingon|doctor|ooze)\b|\b(?:dwarves|elves|wolves|goblins|orcs|armies|wizards|sphinxes|angels|thopters|officers|phyrexians|ninjas|rogues|squirrels|nephilim|cats|zombies|klingons|warriors|tribbles|faeries|vulcans) (?:and |you control|have |get |creature|enter)|\b(?:choose a creature type|number of creature types|halflingcycling|affinity for (?:elves|vulcans))\b/.test(typeChecks)) {
    add("kindred_support", "Checks a creature subtype or the number of creature types.");
  }
  if (/\b(?:each|target|another|other|of|sacrificed?|whenever|for|put) (?:other |a |an )?(?:dwarf|dragon|angel|wizard|klingon|sphinx|bear|phyrexian|officer|wolf)\b|\b(?:bears|wolves|officers|faeries|klingons|phyrexian creatures) you control|\b(?:non-human|non-faerie) creature|\b(?:more|other) (?:bears|wolves)|\bcreature types among\b/.test(typeChecks)) {
    add("kindred_support", "A conditional effect depends on the creature type.");
  }
  if (/\b(?:cast an artifact|sacrifice an artifact|sacrifice another creature or artifact|on target artifact|untap x target artifacts|artifact card from|food artifacts|copy of (?:any|target) artifact|artifact spells you cast|untapped artifacts|enchanted artifact|whenever an artifact|each artifact your opponents control|spacecraft (?:spell|card|you control)|target spacecraft|control a spacecraft|assimilate (?:one|target)|historic permanents?|artifact card is revealed|artifact in addition|stations spacecraft|borg artifact creature tokens?)\b/.test(rules) &&
      !/\b(?:destroy|exile|counter|return) target artifact\b/.test(rules)) {
    add("artifact_support", "Uses or rewards artifacts or Spacecraft.", 0.4);
  }
  if (/\bprowess\b/.test(rules)) {
    add("spellslinger", "Noncreature spells trigger a bonus.");
  }
  if (/\b(?:if it's a dwarf|if a dragon is dealt|other officers,|wolf creature you control|crabs, lobsters)\b/.test(typeChecks)) {
    add("kindred_support", "An effect specifically depends on creature type.");
  }
  if (/\b(?:historic creatures|historic permanents)\b/.test(rules)) {
    add("legendary_support artifact_support", "Historic includes artifacts and legends.");
  }
  if (/\b(?:squad \{|when you cast this spell, copy it|artifact spells you cast have replicate)/.test(rules)) {
    add("copy_support tokens", "Copies a permanent spell or creates a token copy.");
  }
  if (/\bcreate (?:that many |ten |an? |[a-z]+, )[^.]*\btokens?\b/.test(rules) && !/\b(?:opponent|controller|they) creates? |gift a treasure|would create/.test(rules)) {
    add("tokens", "Creates tokens under your control.");
  }
  if (card.layout === "prepare") {
    add("copy_support", "Prepared permits casting a copy of the attached spell.", 0.3);
    if (/whenever you scry or surveil/.test(rules) && !/becomes prepared|draw a card/.test(rules)) exclude("repeatable_advantage");
  }
  if (/assimilate/.test(rules) && /\+1\/\+1 counter/.test(text)) {
    add("counter_support", "Assimilation places a +1/+1 counter.");
  }
  if (/\b(?:copy (?:that card|those cards)|tokens that are copies|demonstrate)\b/.test(rules)) {
    add("copy_support", "Makes copies of spells or permanents.");
  }
  if (/\b(?:when you cast this spell, copy it|artifact spells you cast have replicate|demonstrate)/.test(rules) && isPermanentCard(card)) {
    add("token_support", "Permanent spell copies resolve as tokens.");
  }
  if (/\b(?:double |doubles |tripled\b)/.test(rules) && !/\b(?:strike|copy|copies|instant|sorcery|noncreature spell)\b/.test(rules)) {
    exclude("spellslinger copy_support");
  }
  if (/\b(?:target opponent creates|each opponent creates)\b/.test(rules) && !/\bcreate\b/.test(rules)) {
    exclude("token_support tokens");
  }
  if (/\b(?:instant or sorcery|instant and sorcery) spells? (?:from|you|your)|\bnoncreature spells? (?:you|this|during)/.test(rules)) {
    add("spellslinger", "Rewards or enables instant and sorcery spells.");
  }
  if (/ward.sacrifice/.test(rules) && !rules.replace(/ward.sacrifice/g, "").includes("sacrifice")) {
    exclude("sacrifice_support");
  }
  if (/creatures? (?:you control )?(?:died this turn|die,|died this way)|each player sacrifices a creature|when [^.]* (?:enters or dies|die), create/.test(rules)) {
    add("sacrifice_support", "Can benefit from creatures dying or being sacrificed.", 0.3);
  }
  if (/instant or sorcery spell|noncreature spell/.test(rules) && /when you next cast|you may cast an instant|cast your first|whenever you cast|exile target instant or sorcery card/.test(rules)) {
    add("spellslinger", "Interacts with your noncreature spells.");
  }
  if (/\b(?:other officers,|if it's a dwarf|if a dragon is dealt)/.test(rules)) {
    add("kindred_support", "Grants a creature-type specific bonus.");
  }
  if (/\b(?:legendary (?:elf|wizards?|permanents?)|legendary card from your graveyard)\b/.test(rules)) {
    add("legendary_support", "Rewards legendary cards.");
  }
  if (/borg artifact creature tokens|on up to one target artifact|enchant artifact or non-aura enchantment/.test(rules)) {
    add("artifact_support", "Uses or creates artifacts.");
  }
  if (/this enchantment becomes a [^.]*creature|enchanted permanent is a [^.]*creature/.test(rules)) {
    add("animation_effect", "Turns a noncreature permanent into a creature.");
  }
  if (/\b(?:create|put) [^.]*tokens? that are copies|copy [^.]*target [^.]*card [^.]*graveyard/.test(rules)) {
    add("copy_support", "Creates copies of other objects.");
  }
  if (/number of [^.]*you control|where x is twice/.test(rules) && /twice the number of/.test(rules) && !/instead/.test(rules)) {
    exclude("multiplier_support");
  }
  if (/^target creature has base power and toughness|^choose one [^:]*target creature has base power and toughness/.test(rules)) {
    exclude("animation_effect");
    if (!/0\/0|destroy|exile/.test(rules)) exclude("removal targeted_removal");
    else exclude("combat_support");
  }
  if (/\b(?:remove (?:all|up to three) counters|put a number of \+1\/\+1 counters|amass [a-z]+ \d+)/.test(rules)) {
    add("counter_support", "Adds or removes counters.");
  }
  if (/whenever a token you control enters|tokens? would be created|copies? of permanent spells?/.test(rules)) {
    add("token_support", "Depends on the creation of tokens.");
  }
  if (/\b(?:if you would draw a card, draw two cards instead)/.test(rules)) {
    add("multiplier_support", "Replaces one draw with two.");
  }
  if (/\b(?:instant or sorcery card from your graveyard|copy target [^.]*card in your graveyard)/.test(rules) && /cop(?:y|ies)/.test(rules)) {
    add("spellslinger graveyard_support copy_support", "Copies a graveyard spell.");
    exclude("card_selection");
  }
  if (/artifact creatures you control have|legendary creature|station/.test(rules) && rules.includes("assimilate")) {
    add("counter_support", "Assimilation adds a counter.");
  }
  if (/noncreature spells your opponents/.test(rules) && !/you cast|prowess/.test(rules)) {
    result.add.delete("spellslinger");
  }
  if (/\b(?:whenever a player casts a noncreature spell|copy [^.]*instant or sorcery(?! spell an opponent))/.test(rules)) {
    add("spellslinger", "Rewards casting noncreature spells.");
  }
  if (/your opponents can't win/.test(rules) && /-1\/-1 counters/.test(rules)) {
    add("counter_support", "Interacts with negative counters.");
  }
  if (/\b(?:cast a prepared spell, copy it|you may copy that spell)/.test(rules)) {
    add("copy_support", "Copies a spell.");
  }
  if (/\b(?:tokens? with flying are created instead|artifact creature or equipment spell, you may copy|permanent spells? from among the copies)/.test(rules)) {
    add("token_support tokens", "Creates new tokens or permanent spell copies.");
  }
  if (/double (?!strike)[^.]*power/.test(rules) && !/cop(?:y|ies)|instant|noncreature|sorcery spell/.test(rules)) {
    exclude("copy_support spellslinger");
  }
  if (/whenever you cast an enchantment spell, draw/.test(rules)) {
    add("enchantress", "Draws when you cast enchantments.");
  }
  if (/permanent spells cast this way become tokens/.test(text)) {
    add("token_support", "Copied permanent spells resolve as tokens.");
  }
  if (/enters or dies, you may discard your hand/.test(rules)) {
    add("sacrifice_support", "Can trigger on death, including sacrifice.", 0.28);
  }
}

function checkOther({ add, exclude, card, rules }: RuleContext) {
  if (/\b(?:whenever|at the beginning of)\b[^.]*\b(?:deals? [^.]*(?:each opponent|target opponent|any target)|each opponent loses? [^.]*life)\b/.test(rules)) {
    add("damage_engine", "A recurring trigger deals damage or causes life loss.", 0.48);
  }
  if (/\b(?:each player draws|you and target opponent each draw|target opponent may draw|each player may|assist |demonstrate|target opponent may have you draw)\b/.test(rules)) {
    add("politics", "Offers a benefit or decision to another player.", 0.34);
  }
  if (/\b(?:you may cast a spell from their hand|gain control of target [^.]*an opponent controls|you may play those cards this turn)/.test(rules) && /\b(?:opponent|their library|their hand)\b/.test(rules)) {
    add("theft_support", "Uses another player's resources.");
  }
  if (/\b(?:whenever you gain life|players can't gain life)/.test(rules) && !/\b(?:you gain [^.]*life|lifelink|food token)\b/.test(rules.replace(/whenever you gain life/g,""))) {
    exclude("lifegain");
  }
  if (/you and target opponent|target players each draw|each player reveals [^.]*draws|they draw seven cards|they may cast a spell|target opponent gains control|another player gains control/.test(rules)) {
    add("politics", "Offers another player a benefit or decision.");
  }
  if (/\b(?:whenever|at the beginning of)[^.]{0,160}(?:target opponent loses|damage to that player|that player loses|damage to each other opponent|they lose \d+ life)|: [^.]*deals? [^.]*damage to (?:any (?:other )?target|each opponent)/.test(rules)) {
    add("damage_engine", "Repeatable damage or life loss.", 0.45);
  }
  if (/\b(?:each player loses \d+ life|damage to each player|each opponent loses life equal to)/.test(rules)) {
    add("group_slug", "Pressures several players' life totals.");
  }
  if (/choose one [^.]*hasn't been chosen|sacrifice this land: each opponent/.test(rules)) {
    exclude("repeatable_finisher");
  }
  if (/\b(?:assimilate|put) [^.]*creature card from that player's graveyard/.test(rules)) {
    add("theft_support battlefield_recursion", "Takes an opponent's creature from their graveyard.");
  }
  if (/\b(?:exiles? cards? from the top of their library|an opponent's library|of their library)[^.]*\. [^.]*you may (?:play|cast)|mana of any type can be spent to cast spells this way/.test(rules)) {
    add("theft_support", "Accesses cards from another player's library.");
  }
  if (/target opponent gains control of target [^.]*you control/.test(rules)) {
    add("donation_support", "Gives an opposing player control of your permanent.");
    exclude("tempo_removal");
    if (!rules.includes("gain control of target")) exclude("theft_support");
  }
  if (/exile [^.]*instead of putting it into its owner's graveyard\. you may cast that card/.test(rules)) {
    add("theft_support", "Can take an opposing countered spell.");
    exclude("repeatable_advantage repeatable_draw card_selection selection");
  }
  if (/you may cast (?:a|an) [^.]*from their hand|you may cast the exiled card|under your control\. exile it at/.test(rules)) {
    add("theft_support", "Can play or control an opponent's card.");
  }
  if (/you may have the value of x|the greatest power among creatures you control/.test(rules)) {
    add("scalable_spell", "Effect varies with a computed value.");
  }
  if (/\b(?:target opponent draws a card\. you draw|any player may activate|each player's turn, that player may draw|target opponent whose turn it is may|assist\b)/.test(rules)) {
    add("politics", "Allows other players to benefit or participate.");
  }
  if (/target opponent[^.]*\bexiles? [^.]*from the top|target opponent exiles cards/.test(rules) && /you may (?:play|cast)/.test(rules)) {
    add("theft_support", "Can cast or play opposing cards.");
  }
  if (/you can't cast this spell unless/.test(rules)) {
    add("timing_restriction", "Restricts casting this card, not opposing spells.", 0.25);
    if (!rules.includes("opponent")) exclude("hate_piece stax_piece");
  }
  if (/double your life total/.test(rules)) {
    add("lifegain", "Increases a positive life total.");
  }
  if (/target permanent you control[^.]*\. [^.]*another player [^.]*gain control/.test(rules)) {
    add("politics donation_support", "Offers your permanent to another player.");
    exclude("theft_support");
  }
  if (/whenever [^.]*enters or attacks, assimilate|each opponent exiles the top|you may cast a card that player milled|permanent you control but don't own/.test(rules)) {
    add("theft_support", "Uses objects owned by other players.", 0.42);
  }
  if (/opponent loses 1 life|deals [^.]*damage to (?:a random opponent|each other opponent|that creature's controller)|deals 2 damage to each opponent/.test(rules) && /whenever|\{t\}:/.test(rules)) {
    add("damage_engine", "Can repeatedly damage opponents or cause life loss.", 0.44);
  }
  if (/each player may|each opponent/.test(rules) && /any player may activate this ability but only as a sorcery/.test(rules)) {
    add("timing_restriction", "Activation is restricted to sorcery speed.", 0.24);
  }
  if (/\b(?:damage to each opponent and you gain 1 life|each opponent loses 1 life and you gain 1 life|this land deals 1 damage|three or more promotion counters)/.test(rules) && !/\bx\b/.test(rules)) {
    exclude("repeatable_finisher");
  }
  if (/at the beginning of the next upkeep|put a card exiled with this saga into/.test(rules) && /exiled with this saga/.test(rules)) {
    add("timing_delay", "Exiled cards arrive in a later chapter.", 0.2);
  }
  if (/creatures you control gain trample and get \+x\/\+0/.test(rules)) {
    add("finisher", "Scalable team-wide power and trample can close combat.");
  }
  if (/^amass [a-z]+ \d+/.test(rules) && !/\bx\b/.test(rules)) {
    exclude("scalable_spell");
  }
  if (/any player may activate this ability but only as a sorcery/.test(rules)) {
    add("timing_restriction", "Activation at sorcery speed only.", 0.24);
  }
  if (/whenever [^.]*deals damage to a player|whenever [^.]*attacks/.test(rules) && rules.includes("for each opponent") && rules.includes("goaded")) {
    add("politics", "Distributes permanents among players.");
  }
  if (/under your control all creature cards in your opponents' graveyards/.test(rules)) {
    add("theft_support graveyard_hate", "Uses opposing graveyard cards under your control.");
  }
  if (/becomes prepared/.test(rules) && /damage to target opponent/.test(rules)) {
    add("damage_engine", "Can prepare the damage spell again.");
  }
  if (/sacrifice this (?:creature|artifact)[^.]*deals? \d+ damage to each opponent/.test(rules)) {
    exclude("repeatable_finisher");
  }
  if (/whenever an opponent [^.]*deals? \d+ damage to that player/.test(rules)) {
    add("group_slug", "Punishes actions by each opponent.");
  }
  if (/each opponent gains control/.test(rules) && /goaded/.test(rules)) {
    add("politics", "Distributes goaded creatures among opponents.");
  }
}

export function applyEffectEvidence(card: ScryfallCard, profile: CardRoleProfile) {
  const { add, exclude } = evidence(card);
  for (const [role, hit] of add) {
    if (!profile.roles.has(role)) addRole(profile, role, hit.weight, hit.reason);
  }
  for (const role of exclude) {
    profile.roles.delete(role);
    profile.weights.delete(role);
    profile.reasons.delete(role);
  }
}

export function reconcileHits<T extends string>(
  card: ScryfallCard,
  hits: Map<T, { weight: number; reasons: Set<string> }>,
  supported: readonly T[],
) {
  const { add, exclude } = evidence(card);
  for (const role of supported) {
    const hit = add.get(role);
    // Keep the original analysis' quantity and mana adjustments when relabeling.
    const source = role === "delayed_draw" ? "card_draw" : role === "edict_removal" ? "targeted_removal" : null;
    if (hit && source && exclude.has(source) && hits.has(source as T)) {
      const weight = hits.get(source as T)!.weight;
      hits.set(role, { weight, reasons: new Set([hit.reason]) });
    }
  }
  for (const role of supported) {
    const hit = add.get(role);
    if (exclude.has(role)) hits.delete(role);
    else if (hit && !hits.has(role)) hits.set(role, { weight: hit.weight, reasons: new Set([hit.reason]) });
  }
}
