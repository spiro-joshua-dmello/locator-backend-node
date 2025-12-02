import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { createPinoLogger } from "@bogeychan/elysia-logger";
import { DuckDBConnection } from "@duckdb/node-api";
import { Tile38 } from "@iwpnd/tile38-ts";
import { query as chQuery } from "@lithdew/chdb-bun";
import {
  type BatteryInfoResponse,
  type VehicleInfoResponse,
  iotClient,
} from "@/iot-client.ts";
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
  !process.env.ICEBERG_S3_TABLE_PATH ||
  !process.env.S3_VEHICLE_MAPPING_TABLE_PATH ||
  !process.env.AWS_ACCESS_KEY_ID||
  !process.env.AWS_SECRET_ACCESS_KEY||
  !process.env.CSV_PATH ||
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
 
const duckdb = await DuckDBConnection.create();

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
    if (params.code === process.env.VERIFICATION_CODE)
      return { message: "Verified" };
    set.status = 403;
    return;
  });
 
  app.get(
  "/defaulters",
      async ({ query,set }) => {
        const { country } = query;
    
        if (cache[country] && cache[country].timestamp + TTL > Date.now()) {
          return { data: cache[country].data };
        }
    
        try {
    
          const sql = `
           WITH bill AS (
             SELECT *
             FROM icebergS3(
               '${process.env.ICEBERG_S3_TABLE_PATH}',
               '${process.env.AWS_ACCESS_KEY_ID}',
               '${process.env.AWS_SECRET_ACCESS_KEY}'
             )
             WHERE country_code = '${country}'
           ),
           veh AS (
             SELECT *
             FROM s3(
               '${process.env.S3_VEHICLE_MAPPING_TABLE_PATH}',
               '${process.env.AWS_ACCESS_KEY_ID}',
               '${process.env.AWS_SECRET_ACCESS_KEY}',
               'Parquet'
             )
           )
           
           SELECT 
             bill.fleet_vehicle_number AS vrn,
             veh.device_nc_val AS vcuId,
             bill.driver_nc_name AS driverName,
             bill.driver_nc_phone AS driverPhoneNumber,
             bill.default_no_of_days AS defaultDays,
             bill.bill_day AS billDay
           FROM (
             SELECT
               *,
               ROW_NUMBER() OVER (
                 PARTITION BY fleet_vehicle_number
                 ORDER BY bill_day DESC
               ) AS row_num
             FROM bill
           ) bill
           LEFT JOIN veh
             ON bill.fleet_vehicle_number = veh.vehicle_number
           WHERE bill.row_num = 1
             AND bill.defaulteras = 'Y'
           ORDER BY bill.bill_day DESC, bill.default_no_of_days;
           `;

          const result = chQuery(sql, "JSON");
          const rows = JSON.parse(result.data).data

          cache[country] = { data: rows, timestamp: Date.now() };
    
          return { data: rows };

        } catch (error:any) {
          console.error("SQL ERROR:", error.message || error);
          set.status = 500;
          return { error: error.message || "IcebergS3 query failed" };
        }

    },
    { query: tQueryDefaultersList }
  );

  app.get(
    "/defaulters/location/parking/:vrn",
    async ({params,set}) => {

      const {vrn} = params;
      const csvPath = `${process.env.CSV_PATH}/home-location/*.csv`;

      const query = 
        `SELECT 
            centroid_latitude As lat,
            centroid_longitude As lon,
            latest_time As timestamp
         FROM read_csv_auto(
            '${csvPath}', 
            HEADER=TRUE, 
            ALL_VARCHAR=TRUE, 
            STRICT_MODE=FALSE,
            NULL_PADDING=TRUE,
            IGNORE_ERRORS=TRUE
         )
         WHERE vehicle_number = ?
        `;

      const result = await duckdb.run(query, [vrn]);

      const rows = await result.getRowObjectsJS();
      // console.log("result:",rows)

      return {data: rows};
    },
    {params: tParamsDefaultersLocationFrequent}
  )

  app.get(
    "/defaulters/location/frequent/:vrn",
    async ({params,set}) => {

      const {vrn} = params;
      const csvPath = `${process.env.CSV_PATH}/parking-location/*.csv`;

      const query = 
        `SELECT 
            centroid_latitude As lat,
            centroid_longitude As lon,
            latest_time As timestamp
         FROM read_csv_auto(
            '${csvPath}', 
            HEADER=TRUE, 
            ALL_VARCHAR=TRUE, 
            STRICT_MODE=FALSE,
            NULL_PADDING=TRUE,
            IGNORE_ERRORS=TRUE
         )
         WHERE vehicle_number = ?
        `;

      const result = await duckdb.run(query, [vrn]);
      const rows = await result.getRowObjectsJS();

      return {data: rows};
    },
    {params: tParamsDefaultersLocationFrequent}
  )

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
        const lat = locationLatitude;
        const lon = locationLongitude;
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
      // Try getting vehicle details from IOT API
      try {
        const { data: responseData } = await iotClient.get<VehicleInfoResponse>(
          `/api/v1/postgresql/vehicles/vehicleInfoById/${params.id}`
        );
        console.log({responseData});
        const isTrackmate = responseData.iotDeviceType === "TRAKMATE";
        const data = {
          lat:
            Number(responseData.locationLatitude) * (isTrackmate ? 1000000 : 1),
          lon:
            Number(responseData.locationLongitude) *
            (isTrackmate ? 1000000 : 1),
          timestamp: responseData.lastUpdatedTime,
          vcu_id: responseData.imeino,
          bms_id: responseData.bmsId,
          boot_status: responseData.bootStatus,
          country: responseData.country,
          gps_receive_time: responseData.gpsReceiveTime,
          imeino: responseData.imeino,
          immobilization: responseData.immobilization,
          iot_status: responseData.iotStatus,
          last_updated_time: responseData.lastUpdatedTime,
          location_speed: responseData.locationSpeed,
          model: responseData.model,
          status: responseData.status,
          total_distance_driven: responseData.totalDistanceDriven,
          vehicle_no: responseData.vehicleNo,
        };
        if (data.lat && data.lon) {
          return { data };
        }
      } catch {}
      // Fallback to geo-indexer service
      const { objects, fields } = await geoIndexerClient
        .scan("assets:vehicle")
        .wherein("vehicle_no", [params.id])
        .limit(1)
        .asObjects();
      if (!objects || objects.length === 0) {
        set.status = 404;
        return { error: "No data found" };
      }
      const { id, object, fields: v } = objects[0];
      const [lon, lat] = (object as Point).coordinates;
      return {
        data: {
          lon,
          lat,
          vcu_id: Number(id),
          ...fieldsToProperties(fields || [], v || []),
        },
      };
    } catch (error) {
      console.log("Error:", error);
      set.status = 500;
      return { error: "Failed to fetch vehicle location" };
    }
  });

  app.get("/assets/battery/:id", async ({ params, set }) => {
    try {
      // Try getting battery details from IOT API
      try {
        const { data: responseData } = await iotClient.get<BatteryInfoResponse>(
          `/api/v1/battery/batteryInfo/${params.id}`
        );
        const data = {
          lat: responseData.latitude,
          lon: responseData.longitude,
          bms_id: responseData.bmsId,
          country: responseData.country,
          imei: responseData.imei,
          last_updated_time: responseData.lastUpdatedTime,
          manufacture_name: responseData.manufactureName,
          soc: responseData.soc,
          soh: responseData.soh,
          status: responseData.status,
          type: null,
          working_status: responseData.workingStatus || null,
        };
        if (data.lat && data.lon) {
          return { data };
        }
      } catch {}
      // Fallback to geo-indexer service
      const { objects, fields } = await geoIndexerClient
        .scan("assets:battery")
        .wherein("bms_id", [params.id])
        .limit(1)
        .asObjects();
      if (!objects || objects.length === 0) {
        set.status = 404;
        return { error: "No data found" };
      }
      const { object, fields: v } = objects[0];
      const [lon, lat] = (object as Point).coordinates;
      return {
        data: { lat, lon, ...fieldsToProperties(fields || [], v || []) },
      };
    } catch (error) {
      console.log("Error:", error);
      set.status = 500;
      return { error: "Failed to get battery info" };
    }
  });

  log.info(`[x] Server started successfully at: http://127.0.0.1:${PORT}`);

  app.listen(PORT);
})(app);
