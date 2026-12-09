import { ToastContainer as ReactToastContainer } from "react-toastify";

/**
 * One global toast host, mounted once in App (also covers /login, which
 * lives outside the admin layout). Same contract as the frontend:
 * rtl, top-left, colored.
 */
export default function ToastContainer() {
  return (
    <ReactToastContainer
      rtl
      position="top-left"
      theme="colored"
      autoClose={4000}
      hideProgressBar={false}
      newestOnTop
      closeOnClick
      pauseOnHover
      draggable
    />
  );
}
