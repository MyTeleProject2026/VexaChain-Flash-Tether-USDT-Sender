import express from "express";import cors from "cors";import helmet from "helmet";
const app=express(),port=process.env.PORT||10000;
const origins=(process.env.ALLOWED_ORIGINS||"").split(",").map(x=>x.trim()).filter(Boolean);
app.use(helmet());app.use(cors({origin(origin,done){if(!origin||origins.includes(origin))return done(null,true);return done(new Error("Origin not allowed"));}}));app.use(express.json({limit:"24kb"}));
app.get("/health",(_,r)=>r.json({ok:true,service:"vexachain-api",mode:"non-custodial-mainnet",time:new Date().toISOString()}));
app.get("/api/public/config",(_,r)=>r.json({chainId:1,network:"Ethereum Mainnet",token:{symbol:"USDT",decimals:6,address:"0xdAC17F958D2ee523a2206206994597C13D831ec7"},custody:false,platformTransferFee:"0"}));
app.get("/api/admin/overview",(q,r)=>{if(!process.env.ADMIN_API_TOKEN||q.get("authorization")!==`Bearer ${process.env.ADMIN_API_TOKEN}`)return r.status(401).json({error:"Unauthorized"});r.json({status:"operational",custody:false,networks:["Ethereum Mainnet"],transferMode:"wallet-signed",platformTransferFee:"0",updatedAt:new Date().toISOString(),notice:"No user balances or transaction analytics are stored by this starter API."})});
app.listen(port,()=>console.log("VexaChain API listening on "+port));