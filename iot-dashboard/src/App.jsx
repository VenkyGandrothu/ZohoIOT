import React, { useState, useEffect } from "react";

function App() {
  const [data, setData] = useState(null);

  const fetchData = async () => {
    const res = await fetch("http://localhost:5000/api/device-data");
    const json = await res.json();
    setData(json);
  };

  useEffect(() => {
    const interval = setInterval(fetchData, 5000); // poll every 5s
    return () => clearInterval(interval);
  }, []);

  return (
    <div style={{ padding: "2rem", fontFamily: "Arial" }}>
      <h1>IoT Dashboard</h1>
      <a href="http://localhost:5000/auth/login">
        <button>Login with Zoho</button>
      </a>
      <div style={{ marginTop: "2rem" }}>
        <h2>Device Data:</h2>
        {data ? <pre>{JSON.stringify(data, null, 2)}</pre> : "No data yet..."}
      </div>
    </div>
  );
}

export default App;
