/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev` or `pnpm codegen`.
 * @module
 */

import type * as amendments from "../amendments.js";
import type * as auth from "../auth.js";
import type * as catalog from "../catalog.js";
import type * as clients from "../clients.js";
import type * as crons from "../crons.js";
import type * as daily from "../daily.js";
import type * as dossier from "../dossier.js";
import type * as events from "../events.js";
import type * as files from "../files.js";
import type * as finances from "../finances.js";
import type * as home from "../home.js";
import type * as http from "../http.js";
import type * as intake from "../intake.js";
import type * as inventories from "../inventories.js";
import type * as invoices from "../invoices.js";
import type * as lib_authCore from "../lib/authCore.js";
import type * as lib_emailHtml from "../lib/emailHtml.js";
import type * as lib_functions from "../lib/functions.js";
import type * as model_catalogue2026 from "../model/catalogue2026.js";
import type * as model_connections from "../model/connections.js";
import type * as model_core from "../model/core.js";
import type * as model_dossier from "../model/dossier.js";
import type * as model_engine from "../model/engine.js";
import type * as model_mail from "../model/mail.js";
import type * as model_settings from "../model/settings.js";
import type * as model_siteFallbacks from "../model/siteFallbacks.js";
import type * as model_siteFields from "../model/siteFields.js";
import type * as model_siteModel from "../model/siteModel.js";
import type * as model_siteRich from "../model/siteRich.js";
import type * as model_siteSanity from "../model/siteSanity.js";
import type * as nav from "../nav.js";
import type * as orders from "../orders.js";
import type * as outbox from "../outbox.js";
import type * as outboxView from "../outboxView.js";
import type * as portal from "../portal.js";
import type * as quotes from "../quotes.js";
import type * as requests from "../requests.js";
import type * as seed from "../seed.js";
import type * as settings from "../settings.js";
import type * as site from "../site.js";
import type * as stock from "../stock.js";
import type * as undo from "../undo.js";
import type * as vendors from "../vendors.js";

import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";

declare const fullApi: ApiFromModules<{
  amendments: typeof amendments;
  auth: typeof auth;
  catalog: typeof catalog;
  clients: typeof clients;
  crons: typeof crons;
  daily: typeof daily;
  dossier: typeof dossier;
  events: typeof events;
  files: typeof files;
  finances: typeof finances;
  home: typeof home;
  http: typeof http;
  intake: typeof intake;
  inventories: typeof inventories;
  invoices: typeof invoices;
  "lib/authCore": typeof lib_authCore;
  "lib/emailHtml": typeof lib_emailHtml;
  "lib/functions": typeof lib_functions;
  "model/catalogue2026": typeof model_catalogue2026;
  "model/connections": typeof model_connections;
  "model/core": typeof model_core;
  "model/dossier": typeof model_dossier;
  "model/engine": typeof model_engine;
  "model/mail": typeof model_mail;
  "model/settings": typeof model_settings;
  "model/siteFallbacks": typeof model_siteFallbacks;
  "model/siteFields": typeof model_siteFields;
  "model/siteModel": typeof model_siteModel;
  "model/siteRich": typeof model_siteRich;
  "model/siteSanity": typeof model_siteSanity;
  nav: typeof nav;
  orders: typeof orders;
  outbox: typeof outbox;
  outboxView: typeof outboxView;
  portal: typeof portal;
  quotes: typeof quotes;
  requests: typeof requests;
  seed: typeof seed;
  settings: typeof settings;
  site: typeof site;
  stock: typeof stock;
  undo: typeof undo;
  vendors: typeof vendors;
}>;

export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
export declare const components: {};
