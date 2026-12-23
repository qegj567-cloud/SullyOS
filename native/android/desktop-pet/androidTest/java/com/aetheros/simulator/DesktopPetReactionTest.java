package com.aetheros.simulator;

import java.util.HashMap;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

/** Uses only the session clock and the same numeric care snapshot as the menu. */
public class DesktopPetReactionTest {
    @Test public void pokesUseSlidingWindowAndResetAfterReactionOrInterruption() {
        DesktopPetService.TapSeries taps = new DesktopPetService.TapSeries();
        assertFalse(taps.tap(100));
        assertFalse(taps.tap(900));
        assertFalse(taps.tap(1301));
        assertTrue(taps.tap(2100));
        assertFalse(taps.tap(2200));
        assertFalse(taps.tap(2300));
        taps.clear();
        assertFalse(taps.tap(2400));
    }

    @Test public void lowCareUsesProjectedEnergyAndNeverRepeatsTheSameGesture() {
        HashMap<String,Object> data = new HashMap<>();
        data.put("energy",36);
        data.put("energyNextAt",5000);
        data.put("energyIntervalMs",600000);
        data.put("satiety",34);
        DesktopPetService.Care care = new DesktopPetService.Care(new JSONObject(data));
        assertEquals("doze",DesktopPetService.tiredAct(care,4999,false,false,null,()->.29));
        assertNull(DesktopPetService.tiredAct(care,4999,false,true,null,()->.30));
        assertNull(DesktopPetService.tiredAct(care,5000,false,false,null,()->.20));
        assertEquals("sigh",DesktopPetService.tiredAct(care,5000,false,false,null,()->.19));
        assertNull(DesktopPetService.tiredAct(care,5000,false,false,"sigh",()->0));
        assertNull(DesktopPetService.tiredAct(care,5000,false,true,null,()->0));
        assertEquals("doze",DesktopPetService.tiredAct(care,5000,true,false,null,()->.99));
        assertNull(DesktopPetService.tiredAct(care,4999,true,true,"doze",()->0));
        assertNull(DesktopPetService.tiredAct(new DesktopPetService.Care(new JSONObject()),4999,false,false,null,()->0));
    }
}
