const form = document.getElementById("transaction-form");
const list = document.getElementById("transaction-list");
const totalEl = document.getElementById("total");
const errorEl = document.getElementById("error");
const transactions = [];
function render() {
  list.innerHTML = "";
  let total = 0;
  transactions.forEach(function (t) {
    const item = document.createElement("li");
    item.textContent = t.description + " : $" + t.amount + " (" + t.type + ")";
    list.appendChild(item);
    if (t.type === "income") {
      total += t.amount;
    } else {
      total -= t.amount;
    }
  });
  totalEl.textContent = total;
}

form.addEventListener("submit", function (event) {
  event.preventDefault();
  const description = document.getElementById("description").value;
  const amount = Number(document.getElementById("amount").value);
  const type = document.getElementById("type").value;
  if(description.trim()=== ""){
    errorEl.textContent="Description is required";
    return;
  }
  if(!Number.isFinite(amount) || amount <= 0){
    errorEl.textContent="Amount must be a number greater than 0.";
    return;
  }
  errorEl.textContent = ""; 
  transactions.push({ description: description, amount: amount, type: type });
  render();
  form.reset();
});

document.getElementById("amount").addEventListener("input", function(){
    errorEl.textContent="";
});