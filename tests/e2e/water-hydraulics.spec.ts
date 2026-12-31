import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";

test("verify a hydraulic proposal and reload the saved pair",async({page})=>{
  test.setTimeout(120000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto("./");
  await page.getByTestId("tab-import").click();
  const geometry="examples/water-system/Geometry.uxml";
  const choose=page.getByLabel("Choose paired UXML");
  await choose.setInputFiles(geometry);
  await page.getByText("AI motion proposal").click();
  await page.getByLabel("Motion proposal",{exact:true}).fill(
    readFileSync("examples/water-hydraulics/pump_trip.json","utf8"));
  await page.getByText("Verify motion").click();
  const review=page.getByTestId("water-review");
  await expect(review).toContainText("0.9418 m");
  const saved=page.waitForEvent("download");
  await page.getByText("Save Simulation.uxml").click();
  const path=await (await saved).path();
  await choose.setInputFiles([geometry,path]);
  await expect(page.getByText(/12 parts · 3 animated · 8 s/)).toBeVisible();
  await expect(review).toContainText("pump_trip");
  await page.getByText("Replace scene and preview").click();
  await expect(page.getByTestId("hud-scene-title")).toContainText("Water system");
  expect(errors).toEqual([]);
});
