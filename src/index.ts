import { Elysia, t } from "elysia";
import { staticPlugin } from "@elysiajs/static";
import { Logestic } from "logestic";
import { createClient } from "@clickhouse/client";

if (
  !process.env.DB_URL ||
  !process.env.DB_AUTH_USERNAME ||
  !process.env.DB_AUTH_PASSWORD ||
  !process.env.DB_NAME
) {
  throw new Error("Please provide all the required environment variables");
}

const clickhouse = createClient({
  url: process.env.DB_URL,
  username: process.env.DB_AUTH_USERNAME,
  password: process.env.DB_AUTH_PASSWORD,
  database: process.env.DB_NAME,
});

const TTL = 1000 * 60 * 30; // 30 min
// const TTL = 1000 * 5;

let cache: Record<string, { data: unknown; timestamp: number } | undefined> =
  {};

const tQueryDefaultersList = t.Object({
  // TODO: Rewrite to enum (KE, RW, BJ, TG)
  country: t.String({
    minLength: 2,
    maxLength: 2,
    error: "invalid query parameter `country` in request",
  }),
});

const tParamsDefaultersLocationFrequent = t.Object({
  deviceId: t.String({
    error: "invalid vehicle number",
  }),
});

const tParamsDefaultersLocationParking = t.Object({
  deviceId: t.String({
    error: "invalid vehicle number",
  }),
});

//
(async function run(app, PORT: number = 8080) {
  app.use(Logestic.preset("common"));

  app.onError(({ code, error }) => {
    if (code === "VALIDATION") {
      return { error: error.message };
    }
  });

  app.use(staticPlugin({ prefix: "/", indexHTML: true }));

  app.get("/health", () => "OK");

  app.get(
    "/defaulters",
    async ({ query }) => {
      const { country } = query;
      if (cache[country] && cache[country].timestamp + TTL > Date.now()) {
        return { data: cache[country].data };
      } else {
        const results = await clickhouse.query({
          query: `SELECT fleet_vehicle_number AS vrn, device_nc_val as vcuId, driver_nc_name AS driverName, driver_nc_phone AS driverPhoneNumber, default_no_of_days AS defaultDays, bill_day AS billDay FROM billings_defaulter JOIN vehicle_number_mapping ON billings_defaulter.fleet_vehicle_number = vehicle_number_mapping.vehicle_number WHERE defaulteras = 'Y' AND country_code = {country_code:String} AND bill_day = today() ORDER BY driver_nc_name;`,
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
    "/defaulters/location/parking/:deviceId",
    async ({ params, set }) => {
      const { deviceId } = params;
      const results = await clickhouse.query({
        query: `SELECT centroid_latitude AS lat, centroid_longitude AS lon, latest_time AS timestamp FROM file('/var/lib/clickhouse/user_files/maps/home-location/*.csv', CSVWithNames) WHERE vcu_id = {deviceId:Int64}`,
        query_params: { deviceId: deviceId },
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
    "/defaulters/location/frequent/:deviceId",
    async ({ params, set }) => {
      const { deviceId } = params;
      const results = await clickhouse.query({
        query: `SELECT centroid_latitude AS lat, centroid_longitude AS lon, latest_time AS timestamp FROM file('/var/lib/clickhouse/user_files/maps/parking-location/*.csv', CSVWithNames) WHERE vcu_id = {deviceId:Int64}`,
        query_params: { deviceId: deviceId },
        format: "JSONEachRow",
      });
      //
      const rows = await results.json();
      //
      return { data: rows };
    },
    { params: tParamsDefaultersLocationParking }
  );

  console.log(`Server started successfully at: http://0.0.0.0:${PORT}`);

  app.listen(PORT);
})(new Elysia());
