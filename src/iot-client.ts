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
  brakeMark: number;
  gear: number;
  controllerCurrent: number;
  controllerTemp: number;
  bikeStatus: string;
  sideStandMark: number;
  speed: number;
  odometer: number;
  engineStatus: string;
  averageSpeed: unknown;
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

export { type VehicleInfoResponse, iotClient };
