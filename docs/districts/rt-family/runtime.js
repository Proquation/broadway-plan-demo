/* RT-family runtime adapter.

   The shared geometry engine predates the June 2026 RT recompilation. For the
   rear-height check, disable its legacy lane-derived lift and resolve the RT
   branch here from the canonical rearLift.accessAttr declaration instead.
   Other geometry/check behavior remains delegated to the shared engine. */
const {CORE: sharedCore, DATA} = require("../../packages/district-engine/core.js");

function replaceRearHeightRows(rows, placed, replacement) {
  const rearByRowName = new Map(
    placed
      .filter(building => building.role === "rear")
      .map(building => [`${building.name} height / storeys`, building])
  );
  return rows.map(row => {
    const building = rearByRowName.get(row.name);
    return building ? replacement(row, building) : row;
  });
}

function checks(parcel, interpreted, scenario, placed, regime, pathway) {
  if (!regime.rearLift) {
    return sharedCore.checks(parcel, interpreted, scenario, placed, regime, pathway);
  }

  const liftRule = regime.rearLift;
  const delegatedRegime = {
    ...regime,
    rearLift: {...liftRule, orNoSecondaryAccess: false}
  };
  const rows = sharedCore.checks(
    parcel,
    interpreted,
    scenario,
    placed,
    delegatedRegime,
    pathway
  );

  // Site area independently resolves the first arm of the statutory OR.
  if (parcel.attrs.area < liftRule.areaLt) return rows;

  const access = parcel.attrs[liftRule.accessAttr];
  const branchKey = access === true ? "true" : access === false ? "false" : "unknown";
  const branch = liftRule.accessBranches?.[branchKey] ||
    (branchKey === "true" ? "base" : branchKey === "false" ? "lift" : liftRule.unknown);
  if (branch === "base") return rows;

  if (branch === "lift") {
    return replaceRearHeightRows(rows, placed, (_row, building) => ({
      cl: liftRule.clause,
      name: `${building.name} height / storeys`,
      measured: `${building.top} m / ${building.storeys} st (${building.roofName})` +
        ` · rear limit lifted to ${liftRule.h} m`,
      pass: building.top <= liftRule.h && building.storeys <= liftRule.st,
      dep: false,
      na: false
    }));
  }

  return replaceRearHeightRows(rows, placed, (_row, building) => ({
    cl: liftRule.clause,
    name: `${building.name} height / storeys`,
    measured: `${building.top} m / ${building.storeys} st (${building.roofName})` +
      ` · ${liftRule.accessAttr} is unknown; lane presence is not a proxy`,
    pass: null,
    dep: true,
    na: false,
    status: "data_needed"
  }));
}

const CORE = {...sharedCore, checks};
module.exports = {CORE, DATA};
