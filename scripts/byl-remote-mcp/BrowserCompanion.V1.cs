// Windows local-consent host. Standing authorization is checked only in the signed local engine; no remote approval command.
using System;
using System.IO;
using System.IO.Pipes;
using System.Diagnostics;
using System.Drawing;
using System.Text;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;
class BrowserCompanion : Form {
 const string PipeName="BYL-DC-Interactive-User-V1";
 const int MaxFrame=65536;
 static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=MaxFrame,RecursionLimit=32};
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetNamedPipeClientSessionId(SafePipeHandle h,out uint s);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetNamedPipeServerSessionId(SafePipeHandle h,out uint s);
 [DllImport("user32.dll",SetLastError=true)]static extern IntPtr OpenInputDesktop(uint f,bool i,uint a);
 [DllImport("user32.dll",SetLastError=true)]static extern bool GetUserObjectInformation(IntPtr h,int x,StringBuilder b,int l,out int n);
 [DllImport("user32.dll")]static extern bool CloseDesktop(IntPtr h);
 static bool Unlocked(){IntPtr h=OpenInputDesktop(0,false,1);if(h==IntPtr.Zero)return false;try{var b=new StringBuilder(128);int n;return GetUserObjectInformation(h,2,b,256,out n)&&b.ToString()=="Default";}finally{CloseDesktop(h);}}
 static int Session(){return Process.GetCurrentProcess().SessionId;}
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetNamedPipeServerProcessId(SafePipeHandle h,out uint pid);
 [DllImport("kernel32.dll",SetLastError=true)]static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
 [DllImport("advapi32.dll",SetLastError=true)]static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool CloseHandle(IntPtr h);
 static bool SameUserServer(SafePipeHandle h){
  uint pid;if(!GetNamedPipeServerProcessId(h,out pid))return false;
  IntPtr process=OpenProcess(0x1000,false,pid),token=IntPtr.Zero;
  if(process==IntPtr.Zero)return false;
  try{if(!OpenProcessToken(process,8,out token))return false;
   using(var peer=new WindowsIdentity(token))using(var self=WindowsIdentity.GetCurrent())return peer.User.Equals(self.User);
  }finally{if(token!=IntPtr.Zero)CloseHandle(token);CloseHandle(process);}
 }
 static byte[] Exact(Stream p,int len,int timeoutMs){byte[] b=new byte[len];int n=0;while(n<len){var task=p.ReadAsync(b,n,len-n);if(!task.Wait(timeoutMs))throw new IOException("PIPE_TIMEOUT");int r=task.Result;if(r==0)throw new IOException("PIPE_DISCONNECTED");n+=r;}return b;}
 static string Read(Stream p,int timeoutMs=10000){int len=BitConverter.ToInt32(Exact(p,4,timeoutMs),0);if(len<1||len>MaxFrame)throw new IOException("FRAME_SIZE");return new UTF8Encoding(false,true).GetString(Exact(p,len,timeoutMs));}
 static void Write(Stream p,string s){byte[] b=Encoding.UTF8.GetBytes(s);if(b.Length<1||b.Length>MaxFrame)throw new IOException("FRAME_SIZE");byte[] h=BitConverter.GetBytes(b.Length);p.Write(h,0,4);p.Write(b,0,b.Length);p.Flush();}
 static Dictionary<string,object> Obj(object v){var d=v as Dictionary<string,object>;if(d==null)throw new Exception("INVALID_MESSAGE");return d;}
 static void Pin(string dir,string name,string expected){using(var h=SHA256.Create())using(var f=File.OpenRead(Path.Combine(dir,name)))if(BitConverter.ToString(h.ComputeHash(f)).Replace("-","")!=expected)throw new Exception("SOURCE_HASH");}
 static void Pins(string dir){
 Pin(dir,"browser-approved-runtime.mjs","5BD83606E8DD00E1B2AE1900B269E7F8934771980826B00C272CE03989D65104");
 Pin(dir,"browser-approved-device.mjs","1DF12A725AC2FEC43950307887CED29078E1169E9839174DC84591C9F489E1C6");
 Pin(dir,"browser-approved-driver.mjs","6D319B6D4DC24369DF2CCAE0086769116EAB0ADF58EEA9A2C4D5CC64A26D1184");
 Pin(dir,"browser-approved-submit.mjs","3D4F8E618D6977A72FB261AA092CF7A231E2E09D896D904FFC9927D8F819F10B");
 Pin(dir,"browser-approved-plan.mjs","B5483A576E352E3E44FDC926940E270DA682F8789CFBD3D594B93958C6108308");
 Pin(dir,"package-lock.json","2788097AB4111D6FE22F4C8BBC1821B0ADD097DE9A0739868A664DA7A33CBA2E");
 }
 static void MaintenancePins(string dir){
 Pin(dir,"current-user-maintenance-contract.mjs","C26A0B2B699E193268DAFCAA3DDA1253DDB836B1581D239C31962C77D5E2575D");
 Pin(dir,"current-user-maintenance-worker.mjs","62231AD47775EC3E70529B0C0F6D33BC1E3BDA4C560628C89807431F637DC77F");
 Pin(dir,"current-user-maintenance-browser.mjs","A289825779C878A6B2F6D55C95FFDC585CEA17267E444EC027325397A7947AEE");
 Pin(dir,"current-user-maintenance-runtime.mjs","3CEF0DFE68BE8F35B9588816F7848F94698A1E5C3EC630576F33EAA2D267B08E");
 }
 readonly string config,node,dir; readonly SecurityIdentifier service;
 readonly object sendLock=new object();
 sealed class RequestCycle {
  internal readonly TaskCompletionSource<string> Pending=new TaskCompletionSource<string>(),Terminal=new TaskCompletionSource<string>();
  internal Process Child;
  internal string RequestId;
  internal bool Ready,Approved,Maintenance;
  internal volatile bool Closing;
 }
 RequestCycle current;volatile NamedPipeServerStream pipe;volatile bool stopping;
 Label state=new Label();TextBox preview=new TextBox();Button approve=new Button(),revoke=new Button();
 System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
 BrowserCompanion(string cfg,string nodeExe,string serviceSid){config=Path.GetFullPath(cfg);node=Path.GetFullPath(nodeExe);dir=AppDomain.CurrentDomain.BaseDirectory;service=new SecurityIdentifier(serviceSid);
 // Current logged-in account only. This is a same-user trust boundary, not a system-service isolation boundary.
 using(var self=WindowsIdentity.GetCurrent())if(!service.Equals(self.User)||Session()!=1||!Environment.UserInteractive)throw new Exception("INTERACTIVE_USER_SID_REQUIRED");
 if(!File.Exists(config)||!File.Exists(node)||Path.GetFileName(node)!="node.exe")throw new Exception("LOCAL_CONFIG");
 Text="BYL DC Interactive Desktop V1.0 — local approval";ClientSize=new Size(850,570);StartPosition=FormStartPosition.CenterScreen;
 state.SetBounds(16,12,818,48);state.Text="Waiting for signed request";Controls.Add(state);
 preview.SetBounds(16,65,818,420);preview.Multiline=true;preview.ReadOnly=true;preview.ScrollBars=ScrollBars.Both;preview.WordWrap=false;Controls.Add(preview);
 approve.SetBounds(16,500,260,46);approve.Text="Approve this exact plan once";approve.Enabled=false;Controls.Add(approve);
 revoke.SetBounds(290,500,160,46);revoke.Text="Revoke / stop";revoke.Enabled=false;Controls.Add(revoke);
 approve.Click+=(s,e)=>{var c=current;if(!stopping&&c!=null&&!c.Closing&&c.Ready&&!c.Approved&&Unlocked()){c.Approved=true;approve.Enabled=false;Send(c,"HEARTBEAT");Send(c,"APPROVE|"+c.RequestId);}else StopRequest();};
 revoke.Click+=(s,e)=>StopRequest();
 timer.Interval=500;timer.Tick+=(s,e)=>{var c=current;if(stopping||c==null||c.Closing)return;if(Unlocked())Send(c,"HEARTBEAT");else StopRequest();};
 Shown+=(s,e)=>Start();FormClosing+=(s,e)=>{stopping=true;timer.Stop();var c=current;try{if(c!=null){Send(c,"REVOKE");CloseInput(c);}}catch{}try{var p=pipe;if(p!=null)p.Dispose();}catch{}};
 }
 void StopRequest(){approve.Enabled=false;var c=current;if(c!=null){c.Ready=false;Send(c,"REVOKE");}}
 void Send(RequestCycle c,string value){lock(sendLock){try{if(c==null||c.Child==null||c.Child.HasExited)return;c.Child.StandardInput.WriteLine(value);c.Child.StandardInput.Flush();}catch{}}}
 void CloseInput(RequestCycle c){lock(sendLock){try{if(c!=null&&c.Child!=null&&!c.Child.HasExited)c.Child.StandardInput.Close();}catch{}}}
 void OnUi(Action action){if(!stopping&&!IsDisposed)try{Invoke(action);}catch(InvalidOperationException){if(!stopping)throw;}}
 void Start(){try{Pins(dir);timer.Start();Task.Run((Action)Serve);}catch{state.Text="Local start denied";approve.Enabled=false;}}
 void BeginCycle(RequestCycle c){
 if(stopping||current!=null)throw new Exception("LOCAL_BUSY");
 Pins(dir);if(c.Maintenance)MaintenancePins(dir);current=c;approve.Enabled=false;revoke.Enabled=false;preview.Clear();state.Text="Verifying signed request";
 var runtime=c.Maintenance?"current-user-maintenance-runtime.mjs":"browser-approved-runtime.mjs";
 var args="\""+Path.Combine(dir,runtime)+"\" \""+config+"\"";
 if(c.Maintenance){using(var h=SHA256.Create())args+=" "+BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(service.Value))).Replace("-","").ToLowerInvariant();}
 var psi=new ProcessStartInfo(node,args){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=new UTF8Encoding(false,true),StandardErrorEncoding=new UTF8Encoding(false,true),CreateNoWindow=true,WorkingDirectory=dir};
 psi.EnvironmentVariables.Remove("NODE_OPTIONS");psi.EnvironmentVariables.Remove("NODE_PATH");
 c.Child=new Process{StartInfo=psi,EnableRaisingEvents=true};
 c.Child.OutputDataReceived+=(s,e)=>{if(e.Data!=null&&!stopping)try{string line=e.Data;BeginInvoke(new Action(()=>{if(!stopping&&!c.Closing&&Object.ReferenceEquals(current,c))Receive(c,line);}));}catch{}};
 c.Child.ErrorDataReceived+=(s,e)=>{};
 c.Child.Exited+=(s,e)=>{if(!stopping)try{BeginInvoke(new Action(()=>{if(Object.ReferenceEquals(current,c)){approve.Enabled=false;c.Ready=false;c.Pending.TrySetCanceled();c.Terminal.TrySetCanceled();}}));}catch{}};
 c.Child.Start();c.Child.BeginOutputReadLine();c.Child.BeginErrorReadLine();
 }
 void Receive(RequestCycle c,string line){try{if(line.Length>MaxFrame)throw new Exception("FRAME");var msg=Obj(Json.DeserializeObject(line));string kind=(string)msg["kind"];if(kind=="ready")return;
 if(c.Maintenance){
  if(kind=="maintenance-pending"){if(c.Pending.Task.IsCompleted)throw new Exception("DUPLICATE_PENDING");var receipt=Obj(msg["value"]);var body=Obj(receipt["body"]);if((string)body["event"]!="PENDING")throw new Exception("MAINTENANCE_PENDING");c.RequestId=(string)body["id"];preview.Text="Maintenance request: "+c.RequestId+"\r\nRequester: "+(string)body["principalHash"];c.Ready=true;c.Approved=true;approve.Enabled=false;revoke.Enabled=true;state.Text="Scoped maintenance authorization — accepted";c.Pending.TrySetResult(Json.Serialize(receipt));return;}
  if(kind=="maintenance-terminal"){var v=Obj(msg["value"]);var body=Obj(Obj(v["receipt"])["body"]);if((string)body["id"]!=c.RequestId)throw new Exception("MAINTENANCE_ID");c.Ready=false;approve.Enabled=false;revoke.Enabled=false;state.Text=(string)body["event"];c.Terminal.TrySetResult(Json.Serialize(v));return;}
  throw new Exception("MAINTENANCE_FRAME");
 }
 if(kind=="pending"){if(c.Pending.Task.IsCompleted||c.Approved)throw new Exception("DUPLICATE_PENDING");var value=Obj(msg["value"]);var data=Obj(value["preview"]);c.RequestId=(string)data["id"];var review=new StringBuilder();review.AppendLine("Request: "+c.RequestId);review.AppendLine("Requester: "+(string)data["principalHash"]);var ops=data["plan"] as object[];if(ops==null)throw new Exception("INVALID_PREVIEW");for(int i=0;i<ops.Length;i++)review.AppendLine((i+1)+". "+Json.Serialize(ops[i]));preview.Text=review.ToString();bool policy=data.ContainsKey("authorizationMode")&&((string)data["authorizationMode"])=="standing-policy";state.Text=(policy?"Enrolled standing policy: automatic execution when unlocked. ":"Review the exact plan and files before approving. ")+c.RequestId;c.Ready=true;c.Approved=policy;revoke.Enabled=true;approve.Enabled=!policy&&Unlocked();c.Pending.TrySetResult(Json.Serialize(value["receipt"]));return;}
 if(kind=="terminal"){c.Ready=false;approve.Enabled=false;revoke.Enabled=false;var v=Obj(msg["value"]);var receipt=Obj(v["receipt"]);state.Text=(string)Obj(receipt["body"])["event"];c.Terminal.TrySetResult(Json.Serialize(v));return;}
 if(kind=="fatal")throw new Exception("ENGINE_DENIED");
 }catch{c.Ready=false;approve.Enabled=false;revoke.Enabled=false;state.Text="Request denied";Send(c,"REVOKE");c.Pending.TrySetCanceled();c.Terminal.TrySetCanceled();}}
 bool EndCycle(RequestCycle c){
 if(c==null)return true;
 c.Closing=true;
 OnUi(()=>{if(Object.ReferenceEquals(current,c)){approve.Enabled=false;revoke.Enabled=false;c.Ready=false;}});
 Send(c,"PIPE_LOST");CloseInput(c);
 bool exited=true;try{if(c.Child!=null&&!c.Child.HasExited)exited=c.Child.WaitForExit(15000);}catch(InvalidOperationException){/* Child not started. */}catch{exited=false;}
 if(!exited){OnUi(()=>{timer.Stop();state.Text="Previous engine has not stopped; close and inspect before retrying.";});return false;}
 OnUi(()=>{if(Object.ReferenceEquals(current,c)){current=null;preview.Clear();state.Text="Waiting for signed request";}});
 if(c.Child!=null)c.Child.Dispose();
 return true;
 }
 void Serve(){
 try{
 var security=new PipeSecurity();security.SetAccessRuleProtection(true,false);
 using(var self=WindowsIdentity.GetCurrent())security.AddAccessRule(new PipeAccessRule(self.User,PipeAccessRights.FullControl,AccessControlType.Allow));
 // Only the current logged-in user is granted pipe access; signed plans and local authorization remain mandatory.
 while(!stopping){
  RequestCycle c=null;
  using(var p=new NamedPipeServerStream(PipeName,PipeDirection.InOut,1,PipeTransmissionMode.Byte,PipeOptions.Asynchronous,4096,4096,security)){
   pipe=p;
   try{
    if(stopping)return;
    // Keep an idle listener available. FormClosing disposes it to unblock.
    p.WaitForConnection();if(stopping)return;
    uint session;if(!GetNamedPipeClientSessionId(p.SafePipeHandle,out session)||session!=1)throw new IOException("PEER_SESSION");
    string hello=Read(p);bool maintenance=hello=="BYL_MAINTENANCE_V1";if(!maintenance&&hello!="BYL_BROWSER_PLAN_V1")throw new IOException("HELLO");bool allowed=false;p.RunAsClient(()=>{using(var i=WindowsIdentity.GetCurrent(true))allowed=i!=null&&i.User.Equals(service);});if(!allowed)throw new IOException("PEER_IDENTITY");
    string envelope=Read(p);if(envelope.Length>32760||envelope.Contains("\r")||envelope.Contains("\n"))throw new IOException("ENVELOPE");
    if(stopping)return;c=new RequestCycle{Maintenance=maintenance};var local=c;OnUi(()=>BeginCycle(local));if(stopping)return;
    Send(c,"REQUEST|"+envelope);if(!c.Pending.Task.Wait(10000))throw new IOException("PENDING_TIMEOUT");Write(p,c.Pending.Task.Result);
    // Remote side has no approval path. Any additional bytes or disconnect revoke.
    var buffer=new byte[1];Task<int> lost=p.ReadAsync(buffer,0,1);
    int first=Task.WaitAny(new Task[]{c.Terminal.Task,lost},300000);
    if(first==0)Write(p,c.Terminal.Task.Result);else{c.Closing=true;Send(c,"PIPE_LOST");}
   }catch{if(c!=null){c.Closing=true;Send(c,"PIPE_LOST");}}
   finally{pipe=null;}
  }
  // Never reuse a consumed grant, pending task, process, or UI state.
  // Wait for the previous child to stop before accepting another request.
  if(!EndCycle(c))return;
 }
 }catch{OnUi(()=>{approve.Enabled=false;revoke.Enabled=false;state.Text="Local pipe unavailable";});}
 }
 static int Relay(bool maintenance){if(Session()!=1||!Environment.UserInteractive)throw new Exception("RELAY_SESSION");Console.SetIn(new StreamReader(Console.OpenStandardInput(),new UTF8Encoding(false,true),false));Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false,true)){AutoFlush=true});string envelope=Console.ReadLine();if(String.IsNullOrEmpty(envelope)||envelope.Length>32760)throw new Exception("ENVELOPE");
 using(var p=new NamedPipeClientStream(".",PipeName,PipeAccessRights.ReadWrite,PipeOptions.Asynchronous,TokenImpersonationLevel.Impersonation,HandleInheritability.None)){
 p.Connect(15000);uint s;if(!GetNamedPipeServerSessionId(p.SafePipeHandle,out s)||s!=1||!SameUserServer(p.SafePipeHandle))throw new IOException("SERVER_IDENTITY");Write(p,maintenance?"BYL_MAINTENANCE_V1":"BYL_BROWSER_PLAN_V1");Write(p,envelope);Console.WriteLine(Read(p));Console.Out.Flush();Console.WriteLine(Read(p,300000));Console.Out.Flush();return 0;}}
 [STAThread]static int Main(string[] a){try{if(a.Length==1&&a[0]=="--relay")return Relay(false);if(a.Length==1&&a[0]=="--maintenance-relay")return Relay(true);if(a.Length!=4||a[0]!="--companion"||Session()!=1||!Environment.UserInteractive)return 3;Application.EnableVisualStyles();Application.Run(new BrowserCompanion(a[1],a[2],a[3]));return 0;}catch{Console.Error.WriteLine("BROWSER_COMPANION_DENIED");return 1;}}
}
