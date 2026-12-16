import azStorefront from "./storefront";
import azAdmin from "./admin";

const az = {
  ...azStorefront,
  Admin: azAdmin,
};

export default az;
