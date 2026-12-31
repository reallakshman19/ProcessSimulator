import {test,expect} from "@playwright/test";

test("the editor water export stages with each scenario and loads on approval",async({page})=>{
  test.setTimeout(120000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  await page.goto("./");
  await page.getByTestId("tab-import").click();
  for(const name of ["Normal","DrawOff","PumpTrip","ValveClosure"]){
    await page.getByLabel("Choose paired UXML").setInputFiles(
      ["Geometry",name].map(n=>"examples/water-system/"+n+".uxml"));
    await expect(page.getByText(/Water system · 12 parts · 3 animated/)).toBeVisible();
  }
  await expect(page.getByTestId("hud-scene-title")).toContainText("Pump-to-Drum");
  await page.getByText("Replace scene and preview").click();
  await expect(page.getByTestId("hud-scene-title")).toContainText("Water system");
  await page.getByTestId("tab-author").click();
  for(const tag of ["P-101-ROTOR","FV-101-STEM","TK-101-LEVEL"])
    await expect(page.getByTestId("hierarchy-tree")).toContainText(tag);
  await page.getByTestId("undo-btn").click();
  await expect(page.getByTestId("hud-scene-title")).toContainText("Pump-to-Drum");
  expect(errors).toEqual([]);
});
