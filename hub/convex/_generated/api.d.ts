/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev` or `pnpm codegen`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as daily from "../daily.js";
import type * as files from "../files.js";
import type * as http from "../http.js";
import type * as lib_authCore from "../lib/authCore.js";
import type * as lib_emailHtml from "../lib/emailHtml.js";
import type * as lib_functions from "../lib/functions.js";
import type * as model_catalogue2026 from "../model/catalogue2026.js";
import type * as model_core from "../model/core.js";
import type * as model_dossier from "../model/dossier.js";
import type * as model_engine from "../model/engine.js";
import type * as model_mail from "../model/mail.js";
import type * as model_settings from "../model/settings.js";
import type * as nav from "../nav.js";
import type * as outbox from "../outbox.js";
import type * as seed from "../seed.js";
import type * as undo from "../undo.js";

import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  crons: typeof crons;
  daily: typeof daily;
  files: typeof files;
  http: typeof http;
  "lib/authCore": typeof lib_authCore;
  "lib/emailHtml": typeof lib_emailHtml;
  "lib/functions": typeof lib_functions;
  "model/catalogue2026": typeof model_catalogue2026;
  "model/core": typeof model_core;
  "model/dossier": typeof model_dossier;
  "model/engine": typeof model_engine;
  "model/mail": typeof model_mail;
  "model/settings": typeof model_settings;
  nav: typeof nav;
  outbox: typeof outbox;
  seed: typeof seed;
  undo: typeof undo;
}>;

export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
export declare const components: {};
