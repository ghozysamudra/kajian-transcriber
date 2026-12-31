import { version } from "../../package.json";

/** The version of the app, from package.json: "1.0.0" is shown as "1.0". */
export const VERSION = version.replace(/^(\d+\.\d+)\.0$/, "$1");
