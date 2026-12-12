import {chromium} from 'playwright'
import {preview} from 'vite'
const server=await preview({preview:{host:'127.0.0.1',port:4175}})
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try {
 const p=await browser.newPage({viewport:{width:1024,height:640}})
 p.on('console',m=>console.log(m.text().slice(0,800)))
 p.on('pageerror',console.error)
 p.setDefaultTimeout(90000);await p.goto(server.resolvedUrls.local[0])
 await p.waitForSelector('#play:enabled',{timeout:120000})
 await p.screenshot({path:'dist/title.png'})
 await p.click('#race')
 await p.waitForSelector('#hud',{timeout:60000})
 await p.waitForTimeout(1200)
 await p.screenshot({path:'dist/play.png'})
 console.log(await p.locator('#status').textContent())
}finally{await browser.close();server.httpServer.close()}
