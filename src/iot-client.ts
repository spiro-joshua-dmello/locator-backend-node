import axios from "axios";
import { jwtDecode } from "jwt-decode";

type VehicleInfoResponse = {
  imeino: unknown;
  vehicleNo: string;
  country: string;
  model: string;
  status: string;
  lastUpdatedTime: string;
  immobilization: string;
  iotStatus: string;
  serverApiPort: unknown;
  gpsReceiveTime: unknown;
  locationLatitude: number;
  locationLongitude: number;
  locationSpeed: unknown;
  mileageFactor: unknown;
  currentMileage: unknown;
  remainingMileage: unknown;
  totalMileage: unknown;
  totalDistanceDriven: unknown;
  version: unknown;
  chasisNo: string;
  bootStatus: unknown;
  bmsId: string;
  mode: string;
  motorSpeed: number;
  motorTemp: number;
  brakeMark: null | number;
  gear: string;
  controllerCurrent: null | number;
  controllerTemp: number;
  bikeStatus: string;
  sideStandMark: number;
  speed: number;
  odometer: number;
  engineStatus: null | string;
  averageSpeed: unknown;
  locationTimestamp: null | string;
  modelVersion: null | string;
  throttle: string;
  manufactureName: string;
  rpm: null | number;
  motorLockStatus: null | string;
  iotDeviceType: null | string;
};

type BatteryInfoResponse = {
  country: string;
  bmsId: string;
  status: string;
  lastUpdatedTime: string; // ISO date string
  batterySoftwareVersion: string;
  current: number;
  cycleCount: number;
  insideBike: string | null;
  latitude: number;
  longitude: number;
  soc: number;
  soh: number;
  temperatureCell1: number;
  temperatureCell2: number;
  voltage: number;
  chemId: string;
  fullChargeCapacity: number;
  manufactureDate: string;
  manufactureName: string;
  batteryName: string;
  ratedCapacity: number;
  ratedVoltage: number;
  remainingCapacity: number;
  temperatureCell3: number;
  temperatureChargeMos: number;
  temperatureDischargeMos: number;
  temperaturePcb: number;
  temperaturePreCharge: number;
  temperaturePreStart: number;
  bmsBarCode: string;
  deviceTime: number;
  dtuVersion: string;
  gnssSatelliteUsedCount: number;
  gprsApn: string;
  gprsTotalDataUsed: number;
  gpsStatus: number;
  gsmSignalStrength: number;
  historyMaxCellVoltage: number;
  historyMaxChargeCurrent: number;
  historyMaxDischargeCurrent: number;
  historyMaxTemperature: number;
  historyMinCellVoltage: number;
  historyMinTemperature: number;
  iccidNo: string;
  imei: number;
  iotTemperature: number;
  locationSpeed: number;
  statusChargeMosfetStatus: number;
  statusChargerConnectionStatus: number;
  statusChargerIdentifyStatus: number;
  statusCycleCount: number;
  statusDischargeMosfetStatus: number;
  statusHighestCellTemperature: number;
  statusLowestCellTemperature: number;
  statusMosfetTemperature: number;
  statusPackVoltage: number;
  statusPreChargeCircuitStatus: number;
  statusPreDischargeCircuitStatus: number;
  statusPreStartTemperature: number;
  statusRealLightStatus: number;
  statusRealtimeCurrent: number;
  statusSoc: number;
  statusSoh: number;
  statusUsbPowerStatus: number;
  deploymentStatus: string | null;
  deploymentDate: string | null;
  brandName: string | null;
  comments: string | null;
  msisdn: number;
  aerisDeviceId: number;
  serverApiPort: number;
  workingStatus: string | null;
  simStatus: string;
};

const iotClient = axios.create({
  baseURL: process.env.IOT_BACKEND_ENDPOINT,
});

let iotBackendToken: string | null = null;

async function getIotBackendToken() {
  const response = await axios.post(
    `${process.env.IOT_BACKEND_ENDPOINT}/api/v1/user/generate-jwt-token`,
    {
      username: process.env.IOT_BACKEND_USERNAME,
      password: process.env.IOT_BACKEND_PASSWORD,
    }
  );
  iotBackendToken = response.data;
  return iotBackendToken;
}

iotClient.interceptors.request.use(async (config) => {
  if (!iotBackendToken) {
    iotBackendToken = await getIotBackendToken();
  }

  if (!iotBackendToken) {
    throw new Error("Failed to get IoT backend token");
  }

  const decodedToken = jwtDecode(iotBackendToken);

  if (!decodedToken) {
    throw new Error("Failed to decode IoT backend token");
  }

  const isTokenExpired = decodedToken.exp
    ? decodedToken.exp * 1000 < Date.now()
    : true;

  if (isTokenExpired) {
    iotBackendToken = await getIotBackendToken();
  }

  config.headers.Authorization = `Bearer ${iotBackendToken}`;
  return config;
});

export { type VehicleInfoResponse, type BatteryInfoResponse, iotClient };
