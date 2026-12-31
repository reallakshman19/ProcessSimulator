import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("paired preview stages atomically, preserves the active scene on mismatch and undoes once",async({page})=>{
  const errors:string[]=[];
  page.on("response",r=>{if(r.status()>=400)errors.push(r.url());});
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error") errors.push(m.text());});
  await page.goto("./");
  const title=page.getByTestId("hud-scene-title");
  await expect(title).toContainText("Pump-to-Drum");
  await page.getByTestId("tab-import").click();
  const picker=page.getByLabel("Choose paired UXML");
  const geometry="examples/paired/Geometry.uxml",simulation="examples/paired/Simulation.uxml";
  await picker.setInputFiles(geometry);
  await expect(page.getByText("Save Simulation.uxml")).toBeVisible();
  const upload=(name:string,extra="")=>({name:name.split("/").pop()!,mimeType:"application/xml",
    buffer:Buffer.from(readFileSync(name,"utf8")+extra)});
  await picker.setInputFiles([upload(geometry," "),upload(simulation)]);
  await expect(page.getByText(/sha256 geometry mismatch/)).toBeVisible();
  const apply=page.getByRole("button",{name:"Replace scene and preview"});
  await expect(apply).toHaveCount(0);
  await picker.setInputFiles([simulation,geometry]);
  await expect(apply).toBeVisible();
  await expect(title).toContainText("Pump-to-Drum");
  await apply.click();
  await expect(title).toContainText("Water & valve");
  await page.getByTestId("tab-author").click();
  await expect(page.getByTestId("hierarchy-tree")).toContainText("FV-101");
  await expect(page.getByTestId("engine-badge")).toContainText(/ENGINE: (RUST_WASM|TS_FALLBACK)/);
  await page.getByTestId("undo-btn").click();
  await expect(title).toContainText("Pump-to-Drum");
  expect(errors).toEqual([]);
});
