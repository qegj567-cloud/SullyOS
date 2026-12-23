package com.aetheros.simulator;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inspector.WindowInspector;
import android.widget.TextView;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONObject;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import org.junit.Test;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

/** Use an unlocked petqa emulator with overlay permission. No test hooks in the service. */
public class DesktopPetRecoveryTest {
    private final Instrumentation ins = InstrumentationRegistry.getInstrumentation();
    private final Context app = ins.getTargetContext();

    private View window(boolean bubble) {
        AtomicReference<View> result = new AtomicReference<>();
        ins.runOnMainSync(() -> {
            for (View v : WindowInspector.getGlobalWindowViews()) {
                if (!v.isAttachedToWindow()) continue;
                if (bubble ? v instanceof TextView && "test-line".contentEquals(((TextView)v).getText())
                           : "随行桌宠".equals(v.getContentDescription())) {
                    assertNull("duplicate window", result.getAndSet(v));
                }
            }
        });
        return result.get();
    }

    private View awaitWindow(boolean bubble) {
        long until = SystemClock.uptimeMillis() + 4000;
        while (SystemClock.uptimeMillis() < until) {
            View view = window(bubble);
            if (view != null) return view;
            SystemClock.sleep(60);
        }
        throw new AssertionError(bubble ? "missing bubble" : "missing pet");
    }

    private void detach(View v) {
        v.getContext().getSystemService(WindowManager.class).removeViewImmediate(v);
    }

    private void withPet(Consumer<View> test) {
        assumeTrue(Build.VERSION.SDK_INT >= 29);
        assumeTrue("com.aetheros.simulator.petqa".equals(app.getPackageName()));
        assumeTrue(Settings.canDrawOverlays(app));
        Activity host = ins.startActivitySync(new Intent(app, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Bitmap image = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888);
        image.eraseColor(0xff509070);
        DesktopPetService.Frame pose = new DesktopPetService.Frame(image, new Rect(0, 0, 64, 64));
        try {
            ins.runOnMainSync(() -> {
                HashMap<String,String[]> lines = new HashMap<>();
                lines.put("pat",new String[]{"test-line"});
                lines.put("lift",new String[]{"test-line"});
                lines.put("pout",new String[]{"test-pout"});
                lines.put("sleepy",new String[]{"test-sleepy"});
                lines.put("wake",new String[]{"test-wake"});
                DesktopPetService.start(app, "test-session", Collections.singletonMap("idle", pose),
                        80, 80, "stay", lines);
                host.moveTaskToBack(true);
            });
            View first = awaitWindow(false);
            SystemClock.sleep(350);
            test.accept(first);
        } finally {
            ins.runOnMainSync(() -> {
                DesktopPetService.stop(app);
                host.finish();
            });
        }
    }

    @Test public void thirdTapPoutsAndTappingADozeWakesWithoutLeavingTheBottom() {
        withPet(pet -> ins.runOnMainSync(() -> {
            try {
                assertEquals("idle",member(pet,"action").get(pet));
                for (int i=0;i<3;i++) assertTrue(pet.performClick());
                assertEquals("pout",member(pet,"action").get(pet));
                assertNotNull(menuText(popup(pet),"test-pout"));
                assertTrue(pet.performLongClick());
                assertTrue(menuText(popup(pet),"逗TA玩").performClick());
                assertTrue(menuText(popup(pet),"趴睡").performClick());
                assertEquals("doze",member(pet,"action").get(pet));
                assertNotNull(menuText(popup(pet),"test-sleepy"));
                assertTrue(pet.performClick());
                assertEquals("peek",member(pet,"action").get(pet));
                assertNotNull(menuText(popup(pet),"test-wake"));
                assertEquals(2, member(runningService(),"edge").getInt(runningService()));
            } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
        }));
    }

    @Test public void returningFromAppStretchesOnlyAFreeIdlePet() {
        assumeTrue(ValueAnimator.areAnimatorsEnabled());
        withPet(first -> {
            ins.runOnMainSync(() -> {
                DesktopPetService.setForeground(true);
                DesktopPetService.setForeground(false);
            });
            View returned = awaitWindow(false);
            SystemClock.sleep(350);
            ins.runOnMainSync(() -> {
                try {
                    assertEquals("stretch",member(returned,"action").get(returned));
                    invoke(returned,"dock",2);
                    DesktopPetService.setForeground(true);
                    DesktopPetService.setForeground(false);
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
            View tucked = awaitWindow(false);
            SystemClock.sleep(350);
            ins.runOnMainSync(() -> {
                try { assertEquals("idle",member(tucked,"action").get(tucked)); }
                catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
        });
    }

    @Test public void summonRestoresInvisibleWindowWithoutRestartingOrSendingPhotos() {
        withPet(first -> {
            ins.runOnMainSync(() -> {
                try {
                    java.lang.reflect.Field active = DesktopPetService.class.getDeclaredField("running");
                    active.setAccessible(true);
                    DesktopPetService service = (DesktopPetService) active.get(null);
                    Intent summon = new Intent("desktop_pet.summon");
                    service.onStartCommand(summon.putExtra("session", "old"), 0, 1);
                    assertTrue(first.isAttachedToWindow());
                    DesktopPetService.care("test-session",null,true,null);
                    Object session = confirmed(first, "in-flight");
                    first.setVisibility(View.INVISIBLE);
                    service.onStartCommand(summon.putExtra("session", "test-session"), 0, 2);
                    assertFalse(first.isAttachedToWindow());
                    assertEquals("in-flight", member(session,"authorized").get(session));
                    assertEquals(.5f, member(service,"x").getFloat(service), .001f);
                    assertEquals(.5f, member(service,"y").getFloat(service), .001f);
                    assertEquals(0, member(service,"edge").getInt(service));
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
            View second = awaitWindow(false);
            assertNotSame(first,second);
            assertEquals(View.VISIBLE, second.getVisibility());
            assertEquals("test-session", DesktopPetService.activePetId());
            SystemClock.sleep(300);
            ins.runOnMainSync(() -> {
                try {
                    assertNotNull(menuText(popup(second), "正在识图中…"));
                    assertEquals("test-pixels", DesktopPetService.readScreenshot("test-session","in-flight"));
                    assertNull(DesktopPetService.readScreenshot("test-session","in-flight"));
                    DesktopPetService.finishScreenshot("test-session","in-flight","done");
                    assertNotNull(menuText(popup(second),"done"));
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
        });
    }

    @Test public void lostWindowsDoNotCancelSessionOrUndoRecall() {
        withPet(first -> {
            ins.runOnMainSync(() -> detach(first));
            View second = awaitWindow(false);
            assertNotSame(first, second);
            assertEquals("test-session", DesktopPetService.activePetId());
            ins.runOnMainSync(second::performClick);
            View bubble = awaitWindow(true);
            ins.runOnMainSync(() -> detach(bubble));
            // When the tap settles after 900 ms it updates both layouts.
            SystemClock.sleep(1250);
            assertSame(second, window(false));
            assertEquals("test-session", DesktopPetService.activePetId());
            ins.runOnMainSync(() -> {
                detach(second);
                DesktopPetService.stop(app);
            });
            SystemClock.sleep(800);
            assertNull(window(false));
            assertNull(DesktopPetService.activePetId());
        });
    }

    private static TextView menuText(View root, String label) {
        if (root instanceof TextView && label.contentEquals(((TextView)root).getText())) return (TextView)root;
        if (root instanceof ViewGroup) {
            ViewGroup group = (ViewGroup)root;
            for (int i=0; i<group.getChildCount(); i++) {
                TextView found = menuText(group.getChildAt(i),label);
                if (found!=null) return found;
            }
        }
        return null;
    }

    // Only the test fixture supplies a directory token or an already confirmed
    // ticket. No actual screenshots, photo permissions or network are involved.
    private static java.lang.reflect.Field member(Object target, String name) throws ReflectiveOperationException {
        java.lang.reflect.Field field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        return field;
    }

    private static void invoke(Object pet, String name, Object... args) throws ReflectiveOperationException {
        Class<?>[] signature = args.length == 0 ? new Class<?>[0]
                : new Class<?>[]{args[0] instanceof Integer ? int.class : String.class};
        java.lang.reflect.Method method = pet.getClass().getDeclaredMethod(name, signature);
        method.setAccessible(true);
        method.invoke(pet,args);
    }

    private static View popup(View pet) throws ReflectiveOperationException {
        return (View)member(pet,"popup").get(pet);
    }

    @Test public void lostInvitationWindowRetriesOnceWithoutOverridingADecline() {
        withPet(pet -> {
            String token = "test-lost-invite";
            ins.runOnMainSync(() -> {
                try {
                    DesktopPetService.care("test-session",null,true,null);
                    Object session = member(pet,"pet").get(pet);
                    DesktopPetScreenshots source = new DesktopPetScreenshots(app,android.net.Uri.EMPTY,null);
                    member(session,"shots").set(session,source);
                    member(source,"token").set(source,token);
                    member(source,"expires").setLong(source,SystemClock.elapsedRealtime()+30_000);
                    invoke(pet,"invite",token);
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
            ins.waitForIdleSync();
            ins.runOnMainSync(() -> {
                try {
                    View offer = popup(pet);
                    assertNotNull(menuText(offer,"预览"));
                    detach(offer);
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
            SystemClock.sleep(1200);
            ins.runOnMainSync(() -> {
                try {
                    View replacement = popup(pet);
                    assertTrue(replacement.isAttachedToWindow());
                    assertNotNull(menuText(replacement,"刚截的图，可以给我看看吗？"));
                    assertTrue(menuText(replacement,"不给看").performClick());
                    assertNull(DesktopPetService.readScreenshot("test-session",token));
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
            SystemClock.sleep(1100);
            ins.runOnMainSync(() -> {
                try { assertNull(popup(pet)); }
                catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
        });
    }

    @Test public void tuckedScreenshotInvitesMoveInwardAndDeclineNeverReads() {
        withPet(pet -> {
            for (int edge : new int[]{-1,1,2}) {
                String token = "invite-" + edge;
                ins.runOnMainSync(() -> {
                    try {
                        DesktopPetService.care("test-session",null,true,null);
                        Object session = member(pet,"pet").get(pet);
                        DesktopPetScreenshots source = new DesktopPetScreenshots(app,android.net.Uri.EMPTY,null);
                        member(session,"shots").set(session,source);
                        member(source,"token").set(source,token);
                        member(source,"expires").setLong(source,SystemClock.elapsedRealtime()+30_000);
                        invoke(pet,"dock",edge);
                        invoke(pet,"invite",token);
                    } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
                });
                ins.waitForIdleSync();
                ins.runOnMainSync(() -> {
                    try {
                        View box = popup(pet);
                        assertNotNull(menuText(box,"刚截的图，可以给我看看吗？"));
                        assertNotNull(menuText(box,"预览"));
                        WindowManager.LayoutParams ask = (WindowManager.LayoutParams)box.getLayoutParams();
                        WindowManager.LayoutParams actor = (WindowManager.LayoutParams)pet.getLayoutParams();
                        if (edge == -1) assertTrue(ask.x > actor.x);
                        if (edge == 1) assertTrue(ask.x + ask.width < actor.x + actor.width);
                        if (edge == 2) assertTrue(ask.y + ask.height < actor.y);
                        assertNull(DesktopPetService.readScreenshot("test-session",token));
                        assertTrue(menuText(box,"不给看").performClick());
                        assertNull(popup(pet));
                        assertNull(DesktopPetService.readScreenshot("test-session",token));
                        invoke(pet,"invite",token);
                        assertNull(popup(pet));
                    } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
                });
            }
        });
    }

    private static DesktopPetService runningService() throws ReflectiveOperationException {
        java.lang.reflect.Field active = DesktopPetService.class.getDeclaredField("running");
        active.setAccessible(true);
        return (DesktopPetService) active.get(null);
    }

    private static Object confirmed(View pet,String token) throws ReflectiveOperationException {
        Object session = member(pet,"pet").get(pet);
        member(session,"manualShot").setBoolean(session,true);
        member(session,"consent").setLong(session,SystemClock.elapsedRealtime());
        member(session,"authorized").set(session,token);
        member(session,"image").set(session,"test-pixels");
        invoke(runningService(),"timeOutPhoto");
        invoke(pet,"showReading");
        return session;
    }

    @Test public void imageWaitPersistsUntilReplyTimeoutOrHide() {
        withPet(pet -> {
            ins.runOnMainSync(() -> {
                try {
                    DesktopPetService.care("test-session",null,true,null);
                    confirmed(pet,"first");
                    assertEquals("test-pixels",DesktopPetService.readScreenshot("test-session","first"));
                    assertNull(DesktopPetService.readScreenshot("test-session","first"));
                    WindowManager.LayoutParams lp = (WindowManager.LayoutParams)popup(pet).getLayoutParams();
                    assertTrue((lp.flags & WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE) != 0);
                    DesktopPetService.finishScreenshot("test-session","wrong","stale");
                    DesktopPetService.update("test-session",80,80,"stay",Collections.emptyMap());
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
            SystemClock.sleep(3800); // Longer than a normal speech bubble.
            ins.runOnMainSync(() -> {
                try {
                    assertNotNull(menuText(popup(pet),"正在识图中…"));
                    assertNotNull(((TextView)popup(pet)).getCompoundDrawables()[0]);
                    DesktopPetService.finishScreenshot("test-session","first","done","jump");
                    assertNull(member(pet,"readingPulse").get(pet));
                    assertNotNull(menuText(popup(pet),"done"));
                    assertEquals("jump",member(pet,"action").get(pet));
                    invoke(pet,"dismissPopup");
                    Object session = confirmed(pet,"expired");
                    member(session,"consent").setLong(session,SystemClock.elapsedRealtime()-151_000);
                    invoke(runningService(),"timeOutPhoto");
                    DesktopPetService.finishScreenshot("test-session","expired","late");
                    assertNotNull(menuText(popup(pet),"识图超时，这次没收到回复"));
                    invoke(pet,"dismissPopup");
                    confirmed(pet,"hidden");
                    DesktopPetService.setForeground(true);
                    assertNull(popup(pet));
                    assertFalse(pet.isAttachedToWindow());
                    assertEquals("hidden",member(session,"authorized").get(session));
                    assertNull(DesktopPetService.readScreenshot("test-session","expired"));
                    assertNull(DesktopPetService.readScreenshot("wrong-user","hidden"));
                    assertEquals("test-pixels",DesktopPetService.readScreenshot("test-session","hidden"));
                    assertNull(DesktopPetService.readScreenshot("test-session","hidden"));
                    DesktopPetService.finishScreenshot("test-session","hidden","done");
                    assertNull(member(session,"authorized").get(session));
                    assertNull(member(session,"image").get(session));
                    DesktopPetService.setForeground(false);
                    DesktopPetService.finishScreenshot("test-session","hidden","late");
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
            View restored = awaitWindow(false);
            ins.runOnMainSync(() -> {
                try { assertNull(popup(restored)); }
                catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
        });
    }

    @Test public void confirmedOnlySurvivesResumeWithOriginalDeadlineAndCanStillBeCancelled() {
        withPet(pet -> ins.runOnMainSync(() -> {
            try {
                DesktopPetService.care("test-session",null,true,null);
                DesktopPetService service = runningService();
                member(pet,"previewTicket").set(pet,"preview");
                DesktopPetService.setForeground(true);
                assertNull(DesktopPetService.readScreenshot("test-session","preview"));
                DesktopPetService.setForeground(false);
                View next = (View) member(service,"view").get(service);
                assertNull(member(next,"previewTicket").get(next));
                Object session = confirmed(next,"approved");
                long consent = member(session,"consent").getLong(session);
                DesktopPetService.setForeground(true);
                DesktopPetService.setForeground(false);
                assertEquals(consent,member(session,"consent").getLong(session));
                assertEquals("approved",member(session,"authorized").get(session));
                DesktopPetService.setForeground(true);
                member(session,"consent").setLong(session,SystemClock.elapsedRealtime()-119_000);
                invoke(service,"timeOutPhoto");
                assertEquals("approved",member(session,"authorized").get(session));
                member(session,"consent").setLong(session,SystemClock.elapsedRealtime()-151_000);
                assertNull(DesktopPetService.readScreenshot("test-session","approved"));
                invoke(service,"timeOutPhoto");
                assertNull(member(session,"authorized").get(session));
                assertNull(member(session,"image").get(session));
                DesktopPetService.setForeground(false);
                confirmed((View) member(service,"view").get(service),"revoked");
                DesktopPetService.setForeground(true);
                DesktopPetService.care("test-session",null,false,null);
                assertNull(member(session,"authorized").get(session));
                assertNull(member(session,"image").get(session));
                assertNull(DesktopPetService.readScreenshot("test-session","revoked"));
            } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
        }));
    }

    @Test public void feedReceiptsReplaceBusyBubbleAndDisconnectedFeedOffersTheSnackTab() {
        withPet(pet -> ins.runOnMainSync(() -> {
            try {
                HashMap<String,Object> data = new HashMap<>();
                data.put("food",Collections.singletonList("口袋饼干 · 免费"));
                data.put("costs",Collections.singletonList(0));
                DesktopPetService.care("test-session",null,true,new JSONObject(data));
                Object model = member(pet,"pet").get(pet);
                // Simulate a slow, already issued command without a live JS bridge.
                member(model,"command").set(model,"feed");
                member(model,"ticket").set(model,"test-ticket");
                member(model,"issued").setLong(model,SystemClock.elapsedRealtime());
                assertTrue(pet.performLongClick());
                assertTrue(menuText(popup(pet),"点心铺").performClick());
                assertTrue(menuText(popup(pet),"口袋饼干 · 免费").performClick());
                assertNotNull(menuText(popup(pet),"点心还在送，只会喂一次。"));
                JSONObject claim = DesktopPetService.claim("test-session","test-ticket");
                assertEquals("feed",claim.optString("kind"));
                assertTrue(claim.optLong("expiresAt")>System.currentTimeMillis());
                assertFalse(DesktopPetService.claim("test-session","test-ticket").has("kind"));
                DesktopPetService.finishCare("test-session","test-ticket",new JSONObject(data),null);
                assertNotNull(menuText(popup(pet),"啊呜，好吃！"));
                DesktopPetService.finishCare("test-session","test-ticket",null,"late");
                assertNotNull(menuText(popup(pet),"啊呜，好吃！"));
                assertEquals("eatOther",member(pet,"action").get(pet));
                invoke(pet,"finishAction");
                assertEquals(ValueAnimator.areAnimatorsEnabled() ? "jump" : "idle",member(pet,"action").get(pet));
                invoke(pet,"finishAction");
                assertEquals("idle",member(pet,"action").get(pet));
                assertTrue(pet.performLongClick());
                assertTrue(menuText(popup(pet),"点心铺").performClick());
                assertTrue(menuText(popup(pet),"口袋饼干 · 免费").performClick());
                assertNotNull(menuText(popup(pet),"去点心铺"));
                assertNull(member(model,"ticket").get(model));
            } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
        }));
    }

    @Test public void wardrobeKeepsWindowAndPendingPhoto() {
        withPet(first -> {
            ins.runOnMainSync(() -> {
                try {
                    DesktopPetService.care("test-session",null,true,null);
                    Object session = confirmed(first,"in-flight");
                    Bitmap next = Bitmap.createBitmap(64,64,Bitmap.Config.ARGB_8888);
                    next.eraseColor(0xff805040);
                    DesktopPetService.Frame pose = new DesktopPetService.Frame(next,new Rect(0,0,64,64));
                    assertFalse(DesktopPetService.changeLook("old-session",Collections.singletonMap("idle",pose),null,100,80));
                    assertTrue(DesktopPetService.changeLook("test-session",Collections.singletonMap("idle",pose),null,100,80));
                    assertSame(session,member(first,"pet").get(first));
                    assertSame(pose,((java.util.Map<?,?>)member(session,"frames").get(session)).get("idle"));
                    assertEquals(100,member(session,"dp").getInt(session));
                    assertEquals("test-pixels",DesktopPetService.readScreenshot("test-session","in-flight"));
                } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            });
            assertSame(first,window(false));
        });
    }

    @Test public void nativeCardProjectsEnergyFromTheSameSnapshotWithoutDoubleCounting() {
        long next = 1_800_000_000_000L, interval = 900_000L;
        HashMap<String,Object> data = new HashMap<>();
        data.put("energy",65);
        data.put("energyNextAt",next);
        data.put("energyIntervalMs",interval);
        DesktopPetService.Care care = new DesktopPetService.Care(new JSONObject(data));
        assertEquals(65,care.energyAt(next-1));
        assertEquals(66,care.energyAt(next));
        assertEquals(66,care.energyAt(next+interval-1));
        assertEquals(67,care.energyAt(next+interval));
        assertEquals(100,care.energyAt(next+100*interval));
        assertEquals(67,care.energyAt(next+interval));
        assertEquals(65,care.energy);
    }

    @Test public void nativeCardKeepsEnergyForOldOrInvalidSchedules() {
        HashMap<String,Object> data = new HashMap<>();
        data.put("energy",65);
        assertEquals(65,new DesktopPetService.Care(new JSONObject(data)).energyAt(5000));
        for (String key : new String[]{"energyNextAt","energyIntervalMs"}) {
            data.put("energyNextAt",1000);
            data.put("energyIntervalMs",1000);
            data.remove(key);
            assertEquals(65,new DesktopPetService.Care(new JSONObject(data)).energyAt(5000));
            for (Object bad : new Object[]{0,-1,1.5,"1000",true,JSONObject.NULL}) {
                data.put(key,bad);
                assertEquals(65,new DesktopPetService.Care(new JSONObject(data)).energyAt(5000));
            }
        }
    }

    @Test public void nativeCardUsesOneWindowForTabsAndResize() {
        withPet(pet -> {
            HashMap<String,Object> data = new HashMap<>();
            data.put("coins",36);
            data.put("mood",71);
            data.put("satiety",57);
            data.put("energy",65);
            ins.runOnMainSync(() -> {
                DesktopPetService.care("test-session",null,true,new JSONObject(data));
                assertTrue(pet.performLongClick());
            });
            ins.waitForIdleSync();
            ins.runOnMainSync(() -> {
                View menu = null;
                for (View root:WindowInspector.getGlobalWindowViews()) {
                    if (root.isAttachedToWindow() && menuText(root,"点心铺") != null) {
                        assertNull("only one card",menu);
                        menu = root;
                    }
                }
                assertNotNull(menu);
                for (String word : new String[]{"随行桌宠","团子币 36","心情","饱食","元气","71","57","65",
                        "给TA看图","去私聊","贴边藏好","手记","衣柜","成长","收回"}) {
                    assertNotNull(word,menuText(menu,word));
                }
                assertTrue(menuText(menu,"出门").performClick());
                assertTrue(menuText(menu,"出门").isSelected());
                assertNotNull(menuText(menu,"旅行"));
                assertTrue(menuText(menu,"成长").performClick());
                assertNull(menuText(menu,"旅行"));
                assertTrue(menuText(menu,"成长").performClick());
                assertFalse(menuText(menu,"成长").isSelected());
                assertTrue(menuText(menu,"逗TA玩").performClick());
                assertTrue(menuText(menu,"返回").performClick());
                assertTrue(menuText(menu,"＋").performClick());
                assertNotNull(menuText(menu,"88"));
                assertTrue(menu.isAttachedToWindow());
                assertNull(DesktopPetService.consumeMenu("test-session"));
                assertTrue(menuText(menu,"×").performClick());
                assertFalse(menu.isAttachedToWindow());
            });
            assertSame(pet,window(false));
        });
    }

    private void setVoyage(boolean away) {
        HashMap<String,Object> data = new HashMap<>();
        data.put("voyage", away);
        data.put("ends", away ? System.currentTimeMillis() + 60_000 : 0);
        ins.runOnMainSync(() -> DesktopPetService.care("test-session", null, false, new JSONObject(data)));
        ins.waitForIdleSync();
    }

    private int[] colors(View pet) {
        AtomicReference<int[]> rendered = new AtomicReference<>();
        ins.runOnMainSync(() -> {
            int w = pet.getWidth(), h = pet.getHeight();
            Bitmap image = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            pet.draw(new Canvas(image));
            int[] pixels = new int[w * h];
            image.getPixels(pixels, 0, w, 0, 0, w, h);
            rendered.set(pixels);
        });
        return rendered.get();
    }

    private static boolean contains(int[] pixels, int color) {
        for (int pixel : pixels) if (pixel == color) return true;
        return false;
    }

    @Test public void paperSkiffFramesPassengerOnlyDuringVoyage() {
        withPet(pet -> {
            setVoyage(true);
            int[] away = colors(pet);
            assertTrue("aft sail", contains(away, 0xfffff9e9));
            assertTrue("passenger", contains(away, 0xff509070));
            assertTrue("folded bow", contains(away, 0xffffcc85));
            setVoyage(false);
            int[] home = colors(pet);
            assertTrue(contains(home, 0xff509070));
            assertFalse(contains(home, 0xfffff9e9));
            assertFalse(contains(home, 0xffffcc85));
        });
    }

    private static void touch(View pet, long start, int action, int elapsed, int dx) {
        MotionEvent event = MotionEvent.obtain(start, start + elapsed, action,
                pet.getWidth() * .5f + dx, pet.getHeight() * .25f, 0);
        try { pet.dispatchTouchEvent(event); }
        finally { event.recycle(); }
    }

    @Test public void denseCyclesFallBackToEightFramesAndKeepOriginalArtboard() {
        Bitmap image = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888);
        for (String name : new String[]{"lift", "pat", "wave", "walk"}) {
            int expected = "lift".equals(name) || "pat".equals(name) ? 24 : 16;
            String[] keys = DesktopPetService.Cycle.denseKeys(name);
            assertEquals(expected, keys.length);
            HashMap<String,DesktopPetService.Frame> frames = new HashMap<>();
            for (String key : keys)
                frames.put(key, new DesktopPetService.Frame(image, new Rect(2, 2, 24, 24)));
            assertEquals(expected, frames.size());
            DesktopPetService.Cycle dense = new DesktopPetService.Cycle(frames, name, 960, 450, "idle");
            assertEquals(expected, dense.poses.length);
            for (int i = 0; i < expected; i++) assertSame(frames.get(keys[i]), dense.at(i * 960 / expected));
            frames.remove(name + "_1");
            assertEquals(8, new DesktopPetService.Cycle(frames, name, 960, 450, "idle").poses.length);
        }
        DesktopPetService.Frame trimmed = DesktopPetService.Frame.trim(
                Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888), new Rect(60, 16, 188, 229));
        assertEquals(256, trimmed.side);
        assertEquals(new Rect(59, 15, 189, 230), trimmed.bounds);
        assertEquals(130, trimmed.bitmap.getWidth());
        trimmed.bitmap.recycle();
        image.recycle();
    }

    @Test public void cyclesKeepAllEightPosesInOneCropAndSupportOldArt() {
        String[] keys = {"lift", "lift1", "lift2", "lift3", "liftAlt", "lift5", "lift6", "lift7"};
        Bitmap image = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888);
        HashMap<String,DesktopPetService.Frame> frames = new HashMap<>();
        frames.put("idle", new DesktopPetService.Frame(image, new Rect(10, 10, 22, 22)));
        for (int i = 0; i < keys.length; i++)
            frames.put(keys[i], new DesktopPetService.Frame(image, new Rect(i, 2, 21 + i, 30)));
        DesktopPetService.Cycle loop = new DesktopPetService.Cycle(frames, "lift", 1050, 900, "lift");
        assertEquals(new Rect(0, 2, 28, 30), loop.ink);
        for (int i = 0; i < keys.length; i++) {
            long first = (1050 * i + 7) / 8;
            assertSame(frames.get(keys[i]), loop.at(first));
            assertSame(loop.at(first), loop.at(1050 + first));
        }
        frames.remove("lift3");
        DesktopPetService.Cycle old = new DesktopPetService.Cycle(frames, "lift", 1050, 900, "lift");
        assertSame(frames.get("lift"), old.at(449));
        assertSame(frames.get("liftAlt"), old.at(450));
        assertSame(frames.get("lift"), old.at(900));
        DesktopPetService.Cycle still = new DesktopPetService.Cycle(frames, "walk", 616, 460, "idle");
        assertSame(frames.get("idle"), still.at(459));
    }

    @Test public void idleScalesBetweenBlinksAndStopsOnPickup() {
        withPet(pet -> {
            assumeTrue(ValueAnimator.areAnimatorsEnabled() && pet.isHardwareAccelerated());
            ins.runOnMainSync(pet::performClick);
            SystemClock.sleep(1250); // Allow the 900 ms tap to return to idle.
            HashSet<Float> samples = new HashSet<>();
            for (int i = 0; i < 30; i++) {
                ins.runOnMainSync(() -> samples.add(pet.getScaleY()));
                SystemClock.sleep(17);
            }
            assertTrue("distinct idle scales: " + samples.size(), samples.size() >= 10);
            ins.runOnMainSync(() -> {
                long start = SystemClock.uptimeMillis() - 20;
                int dx = -Math.round(20 * pet.getResources().getDisplayMetrics().density);
                touch(pet, start, MotionEvent.ACTION_DOWN, 0, 0);
                touch(pet, start, MotionEvent.ACTION_MOVE, 12, dx);
                assertEquals(1f, pet.getScaleY(), 0f);
                touch(pet, start, MotionEvent.ACTION_CANCEL, 20, dx);
            });
        });
    }

    private void awaitPaint(View pet) {
        CountDownLatch frame = new CountDownLatch(1);
        ins.runOnMainSync(() -> pet.postOnAnimation(frame::countDown));
        try { assertTrue(frame.await(2,TimeUnit.SECONDS)); }
        catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new AssertionError(interrupted);
        }
    }

    @Test public void continuousDragDefersLineUntilStillAndResumeClosesIt() {
        withPet(pet -> {
            long start = SystemClock.uptimeMillis();
            int dx = -Math.round(20 * pet.getResources().getDisplayMetrics().density);
            ins.runOnMainSync(() -> {
                touch(pet,start,MotionEvent.ACTION_DOWN,0,0);
                touch(pet,start,MotionEvent.ACTION_MOVE,12,dx);
            });
            // Stay in motion well past the old 600 ms forced popup.
            for (int i=0; i<36; i++) {
                int elapsed=(int)(SystemClock.uptimeMillis()-start)+20;
                int offset=dx - i;
                ins.runOnMainSync(()->touch(pet,start,MotionEvent.ACTION_MOVE,elapsed,offset));
                assertNull(window(true));
                SystemClock.sleep(22);
            }
            assertNotNull(awaitWindow(true));
            ins.runOnMainSync(()->touch(pet,start,MotionEvent.ACTION_MOVE,
                    (int)(SystemClock.uptimeMillis()-start),dx));
            awaitPaint(pet);
            assertNull(window(true));
            ins.runOnMainSync(()->touch(pet,start,MotionEvent.ACTION_UP,
                    (int)(SystemClock.uptimeMillis()-start),dx));
        });
    }

    @Test public void headDragCommitsPickupLatestFrameAndReleaseWhileGentleStrokeStillPats() {
        withPet(pet -> {
            int dx = -Math.round(12 * pet.getResources().getDisplayMetrics().density);
            long down = SystemClock.uptimeMillis() - 180;
            int[] origin = new int[1];
            ins.runOnMainSync(() -> {
                WindowManager.LayoutParams lp = (WindowManager.LayoutParams)pet.getLayoutParams();
                if (Build.VERSION.SDK_INT >= 34) assertFalse(lp.canPlayMoveAnimation());
                origin[0] = lp.x;
                touch(pet, down, MotionEvent.ACTION_DOWN, 0, 0);
                touch(pet, down, MotionEvent.ACTION_MOVE, 12, dx);
                assertEquals(origin[0] + dx, lp.x);
                touch(pet, down, MotionEvent.ACTION_MOVE, 19, 2 * dx);
                touch(pet, down, MotionEvent.ACTION_MOVE, 24, 3 * dx);
                assertEquals(origin[0] + dx, lp.x);
            });
            awaitPaint(pet);
            ins.runOnMainSync(() -> {
                WindowManager.LayoutParams lp = (WindowManager.LayoutParams)pet.getLayoutParams();
                assertEquals(origin[0] + 3 * dx, lp.x);
                touch(pet, down, MotionEvent.ACTION_MOVE, 29, 4 * dx);
                touch(pet, down, MotionEvent.ACTION_UP, 32, 2 * dx);
                assertEquals(origin[0] + 2 * dx, lp.x);
            });
            awaitPaint(pet);
            ins.runOnMainSync(() -> {
                WindowManager.LayoutParams lp = (WindowManager.LayoutParams)pet.getLayoutParams();
                assertEquals(origin[0] + 2 * dx, lp.x);
                long start = SystemClock.uptimeMillis() - 120;
                touch(pet, start, MotionEvent.ACTION_DOWN, 0, 0);
                touch(pet, start, MotionEvent.ACTION_MOVE, 95, dx);
                touch(pet, start, MotionEvent.ACTION_UP, 115, dx);
                assertEquals(origin[0] + 2 * dx, lp.x);
            });
            assertNotNull(awaitWindow(true));
        });
    }
}
