import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { createPinoLogger } from "@bogeychan/elysia-logger";
import { createClient } from "@clickhouse/client";
import { type ObjectBase, Tile38 } from "@iwpnd/tile38-ts";
import { type VehicleInfoResponse, iotClient } from "@/iot-client.ts";
import {
  tQueryDefaultersList,
  tParamsDefaultersLocationParking,
  tParamsDefaultersLocationFrequent,
  tParamsDefaultersLocationLive,
  tParamsDefaultersMobilization,
  fieldsToProperties,
} from "@/utils.ts";
import { type Point } from "geojson";

const TTL = 1000 * 60 * 30; // 30 min
// const TTL = 1000 * 5;

if (
  !process.env.VERIFICATION_CODE ||
  !process.env.DB_URL ||
  !process.env.DB_AUTH_USERNAME ||
  !process.env.DB_AUTH_PASSWORD ||
  !process.env.DB_NAME ||
  !process.env.GEO_INDEXER_PATH ||
  !process.env.GEO_INDEXER_PASSWORD ||
  !process.env.IOT_BACKEND_ENDPOINT ||
  !process.env.IOT_BACKEND_USERNAME ||
  !process.env.IOT_BACKEND_PASSWORD
) {
  throw new Error("Please provide all the required environment variables");
}

let cache: Record<string, { data: unknown; timestamp: number } | undefined> =
  {};

const log = createPinoLogger({});

const app = new Elysia();

// ⍿ middlewares
app.use(cors()).use(log.into());

const clickhouse = createClient({
  url: process.env.DB_URL,
  username: process.env.DB_AUTH_USERNAME,
  password: process.env.DB_AUTH_PASSWORD,
  database: process.env.DB_NAME,
});

const geoIndexerClient = new Tile38(process.env.GEO_INDEXER_PATH, {
  password: process.env.GEO_INDEXER_PASSWORD,
});

(async function run(app, PORT: number = 8080) {
  app.onError(({ code, error }) => {
    if (code === "VALIDATION") {
      return { error: error.message };
    }
  });

  app.get("/health", () => "OK");

  app.get("/code-verification/:code", async ({ params, set }) => {
    if (params.code === process.env.VERIFICATION_CODE) return { message: "Verified" };
    set.status = 403;
    return;
  });

  app.get(
    "/defaulters",
    async ({ query }) => {
      const { country } = query;
      if (cache[country] && cache[country].timestamp + TTL > Date.now()) {
        return { data: cache[country].data };
      } else {
        const results = await clickhouse.query({
          query: `SELECT fleet_vehicle_number AS vrn, device_nc_val AS vcuId, driver_nc_name AS driverName, driver_nc_phone AS driverPhoneNumber, default_no_of_days AS defaultDays, bill_day AS billDay FROM ( SELECT fleet_vehicle_number, device_nc_val, driver_nc_name, driver_nc_phone, default_no_of_days, bill_day, defaulteras, ROW_NUMBER() OVER (PARTITION BY fleet_vehicle_number, country_code ORDER BY bill_day DESC) AS row_num FROM billings_defaulter JOIN vehicle_number_mapping ON billings_defaulter.fleet_vehicle_number = vehicle_number_mapping.vehicle_number WHERE country_code = {country_code:String} ) AS latest_bills WHERE row_num = 1 AND defaulteras = 'Y' ORDER BY bill_day DESC, default_no_of_days;`,
          query_params: {
            offset: 0,
            defaulteras: "Y",
            country_code: country,
          },
          format: "JSONEachRow",
        });
        const rows = await results.json();
        cache[country] = { data: rows, timestamp: Date.now() };
        return { data: rows };
      }
    },
    { query: tQueryDefaultersList }
  );

  app.get(
    "/defaulters/location/parking/:vrn",
    async ({ params, set }) => {
      const { vrn } = params;
      const results = await clickhouse.query({
        query: `SELECT centroid_latitude AS lat, centroid_longitude AS lon, latest_time AS timestamp FROM file('/var/lib/clickhouse/user_files/maps/home-location/*.csv', CSVWithNames) WHERE vehicle_number = {vrn:String}`,
        query_params: { vrn: vrn },
        format: "JSONEachRow",
      });
      //
      const rows = await results.json();
      //
      return { data: rows };
    },
    { params: tParamsDefaultersLocationFrequent }
  );

  app.get(
    "/defaulters/location/frequent/:vrn",
    async ({ params, set }) => {
      const { vrn } = params;
      const results = await clickhouse.query({
        query: `SELECT centroid_latitude AS lat, centroid_longitude AS lon, latest_time AS timestamp FROM file('/var/lib/clickhouse/user_files/maps/parking-location/*.csv', CSVWithNames) WHERE vehicle_number = {vrn:String}`,
        query_params: { vrn: vrn },
        format: "JSONEachRow",
      });
      //
      const rows = await results.json();
      //
      return { data: rows };
    },
    { params: tParamsDefaultersLocationParking }
  );

  app.get(
    "/defaulters/location/live/:vrn",
    async ({ params, set }) => {
      const { vrn } = params;
      set.headers["content-type"] = "application/json";
      try {
        const {
          data: {
            model,
            locationLatitude,
            locationLongitude,
            lastUpdatedTime: timestamp,
          },
        } = await iotClient.get<VehicleInfoResponse>(
          `/api/v1/postgresql/vehicles/vehicleInfoById/${vrn}`
        );
        const lat =
          model === "Ekon" ? locationLatitude / 1000000 : locationLatitude;
        const lon =
          model === "Ekon" ? locationLongitude / 1000000 : locationLongitude;
        return { data: { lat, lon, timestamp } };
      } catch (error) {
        // console.error(error.response.data);
        set.status = 500;
        return { error: "Failed to get vehicle info" };
      }
    },
    { params: tParamsDefaultersLocationLive }
  );

  app.get(
    "/defaulters/lock/:id",
    async ({ params, set }) => {
      const { id } = params;
      set.headers["content-type"] = "application/json";
      try {
        const { data } = await iotClient.post<unknown>(
          `/api/v2/vehicleImmobilization/immobilize/${id}`
        );
        return {};
      } catch (error) {
        // console.error(error.response.data);
        set.status = 500;
        return { error: `Failed to lock: ${id}` };
      }
    },
    { params: tParamsDefaultersMobilization }
  );

  app.get(
    "/defaulters/unlock/:id",
    async ({ params, set }) => {
      const { id } = params;
      set.headers["content-type"] = "application/json";
      try {
        const { data } = await iotClient.get<unknown>(
          `/api/v1/mobilogix/vehicles/mobilize/${id}`
        );
        return {};
      } catch (error) {
        // console.error(error.response.data);
        set.status = 500;
        return { error: `Failed to unlock: ${id}` };
      }
    },
    { params: tParamsDefaultersMobilization }
  );

  app.get("/assets/vehicle/:id", async ({ params, set }) => {
    try {
      const { objects, fields } = await geoIndexerClient
        .scan("assets:vehicle")
        .wherein("vehicle_no", [params.id])
        .limit(1)
        .asObjects();
      const { id, object, fields: v } = objects[0];
      const [lon, lat] = (object as Point).coordinates;
      const data = Object.assign(
        { lon, lat, vcu_id: id },
        fieldsToProperties(fields || [], v || [])
      );
      return { data };
    } catch (error) {
      set.status = 500;
      return { error: "Failed to get vehicle!" };
    }
  });

  app.get("/assets/battery/:id", async ({ params, set }) => {
    try {
      const { objects, fields } = await geoIndexerClient
        .scan("assets:battery")
        .wherein("bms_id", [params.id])
        .limit(1)
        .asObjects();
      const { id, object, fields: v } = objects[0];
      const [lon, lat] = (object as Point).coordinates;
      const data = Object.assign(
        { lon, lat, vcu_id: id },
        fieldsToProperties(fields || [], v || [])
      );
      return { data };
    } catch (error) {
      set.status = 500;
      return { error: "Failed to get battery!" };
    }
  });

  log.info(`[x] Server started successfully at: http://127.0.0.1:${PORT}`);

  app.listen(PORT);
})(app);
