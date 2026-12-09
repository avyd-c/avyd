import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";

export const getEmployees = createAsyncThunk(
  "employee/getEmployees",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/employee");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createEmployee = createAsyncThunk(
  "employee/createEmployee",
  async (body: Record<string, unknown>, ThunkAPI) => {
    try {
      const response = await api.post("/employee/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateEmployee = createAsyncThunk(
  "employee/updateEmployee",
  async (body: Record<string, unknown>, ThunkAPI) => {
    try {
      const response = await api.post("/employee/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteEmployee = createAsyncThunk(
  "employee/deleteEmployee",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/employee/${id}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
