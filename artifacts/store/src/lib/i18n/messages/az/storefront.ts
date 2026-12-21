import core from "./core";
import catalog from "./catalog";
import account from "./account";
import platform from "./platform";
import platformConsole from "./platform-console";
import delivery from "./delivery";
import signIn from "./sign-in";
import storeBuy from "./store-buy";
import storeBrowse from "./store-browse";
import storeChrome from "./store-chrome";

const azStorefront = {
  ...core,
  ...catalog,
  ...account,
  ...platform,
  ...platformConsole,
  ...delivery,
  ...signIn,
  ...storeBuy,
  ...storeBrowse,
  ...storeChrome,
};

export default azStorefront;
