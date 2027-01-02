import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
// 5 h UTC : 6 h ou 7 h à Paris, avant le début de la journée
crons.daily("travaux du matin", { hourUTC: 5, minuteUTC: 0 }, internal.daily.run, {});
export default crons;
