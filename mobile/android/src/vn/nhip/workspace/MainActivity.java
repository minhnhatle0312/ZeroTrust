package vn.nhip.workspace;
import android.Manifest;
import android.app.*;
import android.os.*;
import android.provider.Settings;
import android.content.pm.PackageManager;
import android.webkit.*;
import android.net.Uri;
import android.net.http.SslError;
import android.widget.*;
import org.json.JSONObject;

/** Thin HTTPS client. Passwords/OTP remain handled by Keycloak, never native code. */
public final class MainActivity extends Activity {
 private WebView web;
 private String origin;
 private GeolocationPermissions.Callback locationCallback;
 private String locationOrigin;
 private boolean allowed(String url){
  try{Uri u=Uri.parse(url),base=Uri.parse(origin);return "https".equals(u.getScheme())&&base.getHost().equals(u.getHost())&&u.getPort()==15443;}catch(Exception e){return false;}
 }
 private boolean validServer(String value){
  try{Uri u=Uri.parse(value);if(!"https".equals(u.getScheme())||u.getPort()!=15443||u.getUserInfo()!=null||u.getQuery()!=null||u.getFragment()!=null)return false;
   String[] parts=u.getHost().split("\\.");if(parts.length!=4)return false;int[] n=new int[4];for(int i=0;i<4;i++){n[i]=Integer.parseInt(parts[i]);if(n[i]<0||n[i]>255)return false;}
   return n[0]==10||(n[0]==172&&n[1]>=16&&n[1]<=31)||(n[0]==192&&n[1]==168);
  }catch(Exception e){return false;}
 }
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  origin=getPreferences(MODE_PRIVATE).getString("origin",getString(R.string.default_origin));
  var layout=new LinearLayout(this);layout.setOrientation(LinearLayout.VERTICAL);
  var change=new Button(this);change.setText("Địa chỉ máy chủ / đổi mạng");change.setOnClickListener(v->chooseServer());layout.addView(change);
  web=new WebView(this);layout.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(layout);
  var settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setGeolocationEnabled(true);
  settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){return !allowed(req.getUrl().toString());}
   @Override public void onReceivedSslError(WebView v,SslErrorHandler handler,SslError error){handler.cancel();Toast.makeText(MainActivity.this,"Chứng chỉ không hợp lệ. Kiểm tra máy chủ và CA của dự án.",Toast.LENGTH_LONG).show();}
   @Override public void onPageFinished(WebView v,String url){
    if(allowed(url))v.evaluateJavascript("window.NhipNative=Object.freeze({getIdentity:()=>Promise.resolve(window.prompt('nhip:identity'))});",null);
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onJsPrompt(WebView v,String url,String message,String defaultValue,JsPromptResult result){
    if(!"nhip:identity".equals(message))return false;
    if(!allowed(url)){result.cancel();return true;}
    try{var value=new JSONObject();value.put("kind","android_id");value.put("id",Settings.Secure.getString(getContentResolver(),Settings.Secure.ANDROID_ID));value.put("model",Build.MANUFACTURER+" "+Build.MODEL);result.confirm(value.toString());}catch(Exception e){result.cancel();}return true;
   }
   @Override public void onGeolocationPermissionsShowPrompt(String url,GeolocationPermissions.Callback callback){
    if(!allowed(url)){callback.invoke(url,false,false);return;}
    if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED){callback.invoke(url,true,false);return;}
    locationCallback=callback;locationOrigin=url;requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},51);
   }
  });
  if(validServer(origin))web.loadUrl(origin+"/");else chooseServer();
 }
 private void chooseServer(){
  var input=new EditText(this);input.setSingleLine(true);input.setText(origin);
  new AlertDialog.Builder(this).setTitle("Địa chỉ HTTPS máy chính").setView(input).setNegativeButton("Hủy",null).setPositiveButton("Kết nối",(dialog,which)->{
   String value=input.getText().toString().trim().replaceAll("/+$","");
   if(!validServer(value)){Toast.makeText(this,"Dùng https://IP-NOI-BO:15443",Toast.LENGTH_LONG).show();return;}
   origin=value;getPreferences(MODE_PRIVATE).edit().putString("origin",origin).apply();web.loadUrl(origin+"/");
  }).show();
 }
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
  super.onRequestPermissionsResult(request,permissions,results);
  if(request==51&&locationCallback!=null){locationCallback.invoke(locationOrigin,checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED,false);locationCallback=null;}
 }
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override protected void onDestroy(){web.destroy();super.onDestroy();}
}
