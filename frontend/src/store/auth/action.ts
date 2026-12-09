import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";

export const sendOtp = createAsyncThunk(
  "Auth/sendOtp",
  async (
    body: {
      phonenumber: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/auth/send-otp", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const login = createAsyncThunk(
  "Auth/login",
  async (
    body: {
      phonenumber: string;
      password: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/auth/login-with-password", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const employeeLogin = createAsyncThunk(
  "Auth/employeeLogin",
  async (
    body: {
      username: string;
      password: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/auth/employee-login", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const verifyOtp = createAsyncThunk(
  "Auth/verifyOtp",
  async (
    body: {
      phonenumber: string;
      code: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/auth/login-with-otp", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const setPassword = createAsyncThunk(
  "Auth/setPassword",
  async (
    body: {
      password?: string;
      newPassword: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/auth/set-password", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const forgotPassword = createAsyncThunk(
  "Auth/forgotPassword",
  async (
    body: {
      phonenumber: string;
      otp: string;
      password: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/auth/forgot-password", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const logoutAPI = createAsyncThunk(
  "Auth/logout",
  async (_, ThunkAPI) => {
    try {
      const response = await api.post("/auth/logout");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
