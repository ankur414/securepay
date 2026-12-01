const express = require("express");
const app = express();
const PORT = 3000;

app.get("/api/transactions", function (req, res){
    res.json([]);
});

app.listen(PORT, function (){
    console.log("Server running on port " + PORT);
});
